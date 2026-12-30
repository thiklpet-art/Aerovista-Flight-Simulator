import * as THREE from 'three';

export interface WeatherEffectsUpdateResult {
  lightningFlash: number;
  justStruckLightning: boolean;
}

export interface WeatherEffectsHandles {
  group: THREE.Group;
  update: (
    dt: number,
    elapsed: number,
    cameraPos: THREE.Vector3,
    aircraftVel: THREE.Vector3,
    rainIntensity: number,
    nightFactor: number,
  ) => WeatherEffectsUpdateResult;
  dispose: () => void;
}

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const BOX_W = 68;
const BOX_H = 46;
const BOX_D = 68;

/**
 * GPU-wrapping 3D volumetric rain streaks + storm sheet-lightning controller.
 * Zero per-frame CPU particle iteration: all streaks wrap around the live camera
 * inside the vertex shader and tilt dynamically with wind & aircraft airspeed.
 */
export function createWeatherEffects(isSoftwareGl: boolean): WeatherEffectsHandles {
  const group = new THREE.Group();
  const count = isSoftwareGl ? 900 : 2800;
  const rand = createSeededRandom(9421);

  const positions = new Float32Array(count * 2 * 3);
  const seeds = new Float32Array(count * 2 * 3);
  const metas = new Float32Array(count * 2 * 3); // x: end (0/1), y: threshold (0..1), z: speed mult

  for (let i = 0; i < count; i++) {
    const sx = rand();
    const sy = rand();
    const sz = rand();
    // Spread thresholds smoothly so drizzle starts gently and downpour fills evenly
    const threshold = Math.pow(rand(), 0.85);
    const speedMult = 0.82 + rand() * 0.48;

    for (let end = 0; end < 2; end++) {
      const v = i * 2 + end;
      positions[v * 3] = 0;
      positions[v * 3 + 1] = 0;
      positions[v * 3 + 2] = 0;

      seeds[v * 3] = sx;
      seeds[v * 3 + 1] = sy;
      seeds[v * 3 + 2] = sz;

      metas[v * 3] = end;
      metas[v * 3 + 1] = threshold;
      metas[v * 3 + 2] = speedMult;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
  geo.setAttribute('aMeta', new THREE.BufferAttribute(metas, 3));
  // Large bounding sphere so Three.js never frustum-culls the camera-wrapped rain volume
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10000);

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uRainIntensity: { value: 0 },
      uNightFactor: { value: 0 },
      uLightningFlash: { value: 0 },
      uStreakVec: { value: new THREE.Vector3(0.15, -1.1, 0.08) },
      uDriftVel: { value: new THREE.Vector3(4.5, -24.0, 2.2) },
    },
    vertexShader: /* glsl */ `
      in vec3 aSeed;
      in vec3 aMeta;

      uniform float uTime;
      uniform vec3 uCamPos;
      uniform float uRainIntensity;
      uniform vec3 uStreakVec;
      uniform vec3 uDriftVel;

      out float vAlpha;
      out float vEnd;

      const vec3 BOX_SIZE = vec3(${BOX_W.toFixed(1)}, ${BOX_H.toFixed(1)}, ${BOX_D.toFixed(1)});

      void main() {
        float end = aMeta.x;
        float threshold = aMeta.y;
        float speedMult = aMeta.z;

        // Smooth density activation by rain intensity slider
        float active = smoothstep(threshold, threshold + 0.14, uRainIntensity);
        if (active <= 0.005) {
          vAlpha = 0.0;
          vEnd = end;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }

        // Seamless modulo wrapping inside the camera-centered 3D rain box
        vec3 basePos = aSeed * BOX_SIZE + uDriftVel * (uTime * speedMult);
        vec3 localPos = mod(basePos - uCamPos, BOX_SIZE) - BOX_SIZE * 0.5;
        vec3 worldPos = uCamPos + localPos;

        // Offset tail along aerodynamic relative rain vector
        worldPos += uStreakVec * (end * (0.75 + speedMult * 0.45));

        float dist = length(localPos);
        float nearFade = smoothstep(1.3, 4.2, dist);
        float farFade = smoothstep(33.0, 15.0, dist);
        float edgeFade = smoothstep(0.5, 0.42, max(abs(localPos.x) / BOX_SIZE.x, abs(localPos.z) / BOX_SIZE.z));

        vEnd = end;
        vAlpha = active * nearFade * farFade * edgeFade * (0.28 + uRainIntensity * 0.46);

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform float uNightFactor;
      uniform float uLightningFlash;

      in float vAlpha;
      in float vEnd;

      out vec4 fragColor;

      void main() {
        if (vAlpha <= 0.005) discard;
        // Soft tapered drop streak: crisp leading tip, faint trailing tail
        float taper = mix(1.0, 0.18, vEnd);
        vec3 dayCol = vec3(0.84, 0.90, 0.96);
        vec3 nightCol = vec3(0.42, 0.54, 0.72);
        vec3 col = mix(dayCol, nightCol, uNightFactor);
        col += vec3(0.65, 0.78, 1.0) * uLightningFlash * 0.95;
        fragColor = vec4(col, clamp(vAlpha * taper, 0.0, 0.85));
      }
    `,
  });

  const rainLines = new THREE.LineSegments(geo, material);
  rainLines.frustumCulled = false;
  rainLines.renderOrder = 6;
  rainLines.visible = false;
  group.add(rainLines);

  // Lightning flash timer state (active during heavy storm rain > 68%)
  let nextLightningTimer = 2.8;
  let flashElapsed = 99;
  const streakDir = new THREE.Vector3();
  const relVel = new THREE.Vector3();

  const update = (
    dt: number,
    elapsed: number,
    cameraPos: THREE.Vector3,
    aircraftVel: THREE.Vector3,
    rainIntensity: number,
    nightFactor: number,
  ): WeatherEffectsUpdateResult => {
    const rain = THREE.MathUtils.clamp(rainIntensity, 0, 1);

    // 1. Storm Lightning State Machine (activates when rain > 68%)
    let justStruckLightning = false;
    if (rain > 0.68) {
      const stormNorm = (rain - 0.68) / 0.32; // 0..1
      nextLightningTimer -= dt;
      if (nextLightningTimer <= 0) {
        flashElapsed = 0;
        justStruckLightning = true;
        // More frequent lightning as storm intensifies toward 100%
        const minGap = THREE.MathUtils.lerp(7.5, 3.2, stormNorm);
        const maxGap = THREE.MathUtils.lerp(13.5, 6.8, stormNorm);
        nextLightningTimer = minGap + Math.random() * (maxGap - minGap);
      }
    } else {
      nextLightningTimer = Math.min(nextLightningTimer, 2.5);
    }

    let lightningFlash = 0;
    if (flashElapsed < 0.45) {
      flashElapsed += dt;
      // Realistic double-pulse sheet lightning signature
      if (flashElapsed < 0.07) {
        lightningFlash = Math.sin((flashElapsed / 0.07) * Math.PI);
      } else if (flashElapsed < 0.13) {
        lightningFlash = 0.16;
      } else if (flashElapsed < 0.25) {
        lightningFlash = Math.sin(((flashElapsed - 0.13) / 0.12) * Math.PI) * 0.78;
      } else {
        lightningFlash = Math.max(0, 1 - (flashElapsed - 0.25) / 0.20) * 0.28;
      }
    }

    // 2. 3D Volumetric Falling Rain Streaks
    rainLines.visible = rain > 0.015;
    if (rainLines.visible) {
      const fallSpeed = 20 + rain * 16;
      const windX = 3.5 + rain * 9.5;
      const windZ = 1.8 + rain * 4.5;

      // Relative velocity of rain drops against moving aircraft (clamped so streaks stay sleek & legible)
      relVel.set(
        windX - THREE.MathUtils.clamp(aircraftVel.x * 0.26, -24, 24),
        -fallSpeed - THREE.MathUtils.clamp(aircraftVel.y * 0.22, -14, 14),
        windZ - THREE.MathUtils.clamp(aircraftVel.z * 0.26, -24, 24),
      );
      const relSpeed = relVel.length();
      const streakLength = THREE.MathUtils.clamp(0.75 + relSpeed * 0.042, 0.8, 2.4);
      streakDir.copy(relVel).normalize().multiplyScalar(-streakLength);

      material.uniforms.uTime.value = elapsed;
      (material.uniforms.uCamPos.value as THREE.Vector3).copy(cameraPos);
      material.uniforms.uRainIntensity.value = rain;
      material.uniforms.uNightFactor.value = nightFactor;
      material.uniforms.uLightningFlash.value = lightningFlash;
      (material.uniforms.uStreakVec.value as THREE.Vector3).copy(streakDir);
      (material.uniforms.uDriftVel.value as THREE.Vector3).set(windX, -fallSpeed, windZ);
    }

    return { lightningFlash, justStruckLightning };
  };

  const dispose = () => {
    geo.dispose();
    material.dispose();
  };

  return { group, update, dispose };
}
