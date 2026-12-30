import * as THREE from 'three';
import { groundHeightAt, LAKE_LEVEL } from './terrain';

export const LAKE_CENTER_X = 620;
export const LAKE_CENTER_Z = -280;
const LAKE_HALF_X = 415;
const LAKE_HALF_Z = 565;

// 6 physical deep-water directional Gerstner wave components:
// [dirX, dirZ, steepness, wavelengthMeters]
const GERSTNER_WAVES: ReadonlyArray<[number, number, number, number]> = [
  [0.86, 0.51, 0.22, 38.0],
  [0.42, 0.91, 0.18, 25.5],
  [-0.74, 0.67, 0.14, 17.2],
  [0.95, -0.31, 0.11, 11.8],
  [-0.35, -0.94, 0.08, 7.6],
  [0.64, -0.77, 0.06, 4.9],
];

export interface GerstnerWaterHandles {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  sampleWave: (wx: number, wz: number, elapsed: number, stormFactor?: number) => { height: number; slopeX: number; slopeZ: number };
  update: (elapsed: number, fogDensity: number, fogColor: THREE.Color, nightFactor: number, stormFactor?: number) => void;
  dispose: () => void;
}

/**
 * Generates a tileable procedural capillary-ripple tangent-space normal map for high-frequency water glints.
 */
function createWaterMicroNormalMap(maxAnisotropy: number): THREE.DataTexture {
  const size = 256;
  const heights = new Float32Array(size * size);

  // Tileable multi-frequency harmonic wave heightfield
  const waves: Array<[number, number, number, number]> = [
    [3, 2, 0.35, 0.4],
    [-4, 5, 0.28, 1.7],
    [7, -3, 0.22, 2.9],
    [-8, -6, 0.16, 4.1],
    [11, 9, 0.12, 0.8],
    [-13, 10, 0.09, 5.2],
    [16, -14, 0.06, 2.1],
  ];

  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      let h = 0;
      for (let i = 0; i < waves.length; i++) {
        const [fx, fy, amp, phase] = waves[i];
        h += Math.sin(u * fx + v * fy + phase) * amp;
      }
      heights[y * size + x] = h;
    }
  }

  const data = new Uint8Array(size * size * 4);
  const strength = 1.45;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength;

      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Evaluates the same 6-wave Gerstner displacement on the CPU so sailboats bob and pitch accurately.
 */
export function sampleGerstnerWaveCpu(
  wx: number,
  wz: number,
  elapsed: number,
  stormFactor = 0,
): { height: number; slopeX: number; slopeZ: number } {
  const depth = Math.max(0, LAKE_LEVEL - groundHeightAt(wx, wz));
  const shoreDamp = Math.min(1, Math.max(0, (depth - 0.1) / 3.8));
  const chopMult = 1 + stormFactor * 0.65;
  let h = 0;
  let sx = 0;
  let sz = 0;

  for (let i = 0; i < GERSTNER_WAVES.length; i++) {
    const [dx, dz, steepness, wavelength] = GERSTNER_WAVES[i];
    const k = (Math.PI * 2) / wavelength;
    const speed = Math.sqrt(9.81 / k);
    const amp = (steepness / k) * 0.42 * chopMult * shoreDamp;
    const phase = k * (dx * wx + dz * wz - speed * elapsed);
    h += amp * Math.sin(phase);
    const d = amp * k * Math.cos(phase);
    sx += d * dx;
    sz += d * dz;
  }

  return { height: LAKE_LEVEL + h, slopeX: sx, slopeZ: sz };
}

export function createGerstnerWater(
  sunDirection: THREE.Vector3,
  horizonFogHex: number,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): GerstnerWaterHandles {
  const segs = isSoftwareGl ? 72 : 124;
  const geo = new THREE.PlaneGeometry(LAKE_HALF_X * 2, LAKE_HALF_Z * 2, segs, segs);
  geo.rotateX(-Math.PI / 2);

  // Precompute true alpine lake depth per vertex so Gerstner waves damp cleanly at the shoreline
  const posAttr = geo.attributes.position;
  const depths = new Float32Array(posAttr.count);
  for (let i = 0; i < posAttr.count; i++) {
    const lx = posAttr.getX(i);
    const lz = posAttr.getZ(i);
    const wx = LAKE_CENTER_X + lx;
    const wz = LAKE_CENTER_Z + lz;
    const groundY = groundHeightAt(wx, wz);
    // Keep slight negative depth values outside the shore for smooth fragment masking
    depths[i] = LAKE_LEVEL - groundY;
  }
  geo.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));

  const microNormalMap = createWaterMicroNormalMap(maxAnisotropy);

  const waveUniforms = GERSTNER_WAVES.map(([dx, dz, q, wl]) => new THREE.Vector4(dx, dz, q, wl));

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: true,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDirection.clone().normalize() },
      uMoonDir: { value: new THREE.Vector3(-0.55, 0.44, 0.70).normalize() },
      uFogColor: { value: new THREE.Color(horizonFogHex) },
      uFogDensity: { value: 0.00052 },
      uNightFactor: { value: 0.0 },
      uStormFactor: { value: 0.0 },
      uMicroNormalMap: { value: microNormalMap },
      uWaves: { value: waveUniforms },
    },
    vertexShader: /* glsl */ `
      in float aDepth;

      uniform float uTime;
      uniform float uStormFactor;
      uniform vec4 uWaves[6];

      out vec3 vWorldPos;
      out vec3 vGerstnerNormal;
      out float vDepth;
      out float vCrestFoam;

      void main() {
        vec4 baseWorld = modelMatrix * vec4(position, 1.0);
        vec3 p = baseWorld.xyz;

        // Smooth shoreline wave attenuation so waves kiss beaches naturally
        float shoreDamp = smoothstep(-0.25, 3.8, aDepth);

        vec3 disp = vec3(0.0);
        vec3 tangent = vec3(1.0, 0.0, 0.0);
        vec3 binormal = vec3(0.0, 0.0, 1.0);
        float jacobianSum = 0.0;

        float chopMult = 1.0 + uStormFactor * 0.65;

        for (int i = 0; i < 6; i++) {
          vec2 dir = normalize(uWaves[i].xy);
          float steepness = uWaves[i].z * 0.42 * chopMult * shoreDamp;
          float wavelength = uWaves[i].w;
          float k = 6.2831853 / wavelength;
          float speed = sqrt(9.81 / k);
          float amp = steepness / k;
          float phase = k * (dot(dir, p.xz) - speed * uTime);

          float c = cos(phase);
          float s = sin(phase);

          disp.x += dir.x * (amp * c);
          disp.y += amp * s;
          disp.z += dir.y * (amp * c);

          // Exact analytical partial derivatives of Gerstner wave surface
          float wa = k * amp;
          tangent += vec3(
            -dir.x * dir.x * (wa * s),
            dir.x * (wa * c),
            -dir.x * dir.y * (wa * s)
          );
          binormal += vec3(
            -dir.x * dir.y * (wa * s),
            dir.y * (wa * c),
            -dir.y * dir.y * (wa * s)
          );

          // Wave crest folding factor for crisp whitecaps
          jacobianSum += wa * s;
        }

        vec3 finalWorld = p + disp;
        vWorldPos = finalWorld;
        vGerstnerNormal = normalize(cross(binormal, tangent));
        vDepth = aDepth;
        vCrestFoam = clamp((jacobianSum - mix(0.32, 0.18, uStormFactor)) * 1.45, 0.0, 1.0);

        gl_Position = projectionMatrix * viewMatrix * vec4(finalWorld, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uMoonDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uNightFactor;
      uniform float uStormFactor;
      uniform sampler2D uMicroNormalMap;

      in vec3 vWorldPos;
      in vec3 vGerstnerNormal;
      in float vDepth;
      in float vCrestFoam;

      out vec4 fragColor;

      vec3 acesFilmic(vec3 x) {
        return (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
      }

      // Dual-layer scrolling capillary ripple normal perturbation
      vec3 sampleMicroNormal(vec2 xz) {
        vec2 uv1 = xz * 0.024 + vec2(uTime * 0.026, uTime * 0.014);
        vec2 uv2 = xz * 0.052 + vec2(-uTime * 0.019, uTime * 0.028);
        vec3 n1 = texture(uMicroNormalMap, uv1).xyz * 2.0 - 1.0;
        vec3 n2 = texture(uMicroNormalMap, uv2).xyz * 2.0 - 1.0;
        return normalize(vec3(n1.xy * 0.6 + n2.xy * 0.45, 1.0));
      }

      // Physical atmospheric sky reflection approximation matching atmosphere.ts (Day & Night)
      vec3 sampleSkyReflection(vec3 reflDir, vec3 sunDir, vec3 moonDir, float night) {
        float h = clamp(reflDir.y, 0.0, 1.0);
        vec3 zenith = mix(vec3(0.06, 0.22, 0.54), vec3(0.005, 0.014, 0.038), night);
        vec3 midSky = mix(vec3(0.24, 0.52, 0.84), vec3(0.016, 0.038, 0.088), night);
        vec3 horizon = uFogColor * mix(1.15, 1.05, night);
        vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.26, h));
        col = mix(col, zenith, smoothstep(0.22, 0.85, h));

        float sunDot = max(dot(reflDir, sunDir), 0.0);
        col += vec3(1.15, 0.98, 0.80) * pow(sunDot, 16.0) * 0.42 * (1.0 - night);

        float moonDot = max(dot(reflDir, moonDir), 0.0);
        col += vec3(0.42, 0.60, 0.92) * pow(moonDot, 22.0) * 0.35 * night;
        return col;
      }

      void main() {
        // Clip cleanly outside terrain waterline with soft feathering
        if (vDepth < -0.35) discard;

        float night = clamp(uNightFactor, 0.0, 1.0);
        vec3 viewVec = cameraPosition - vWorldPos;
        float dist = length(viewVec);
        vec3 V = viewVec / max(dist, 0.0001);
        vec3 L = normalize(uSunDir);
        vec3 Lm = normalize(uMoonDir);
        vec3 activeL = normalize(mix(L, Lm, night));

        // Combine analytical Gerstner normal + capillary micro-ripple normal (agitated by rain drops & gusts)
        vec3 micro = sampleMicroNormal(vWorldPos.xz);
        float microFade = clamp(1.0 - dist / 1450.0, 0.12, 1.0);
        float rippleAmp = 0.28 + uStormFactor * 0.20;
        vec3 baseN = normalize(vGerstnerNormal);
        vec3 N = normalize(vec3(
          baseN.x + micro.x * rippleAmp * microFade,
          baseN.y,
          baseN.z + micro.y * rippleAmp * microFade
        ));

        // Beer-Lambert alpine turquoise -> deep sapphire absorption (deepens to midnight indigo at night / storm slate)
        float cleanDepth = max(0.0, vDepth);
        vec3 shallowColor = mix(vec3(0.075, 0.36, 0.39), vec3(0.015, 0.055, 0.095), night);
        vec3 deepColor = mix(vec3(0.015, 0.085, 0.20), vec3(0.004, 0.016, 0.048), night);
        float absorb = 1.0 - exp(-cleanDepth * 0.18);
        vec3 waterBody = mix(shallowColor, deepColor, absorb);
        waterBody = mix(waterBody, waterBody * vec3(0.65, 0.72, 0.80), uStormFactor * 0.65);

        // Backlit subsurface scattering through sunlit Gerstner wave crests
        vec3 H_sss = normalize(activeL + N * 0.45);
        float sss = pow(clamp(dot(V, -H_sss), 0.0, 1.0), 3.0) * (0.28 + vCrestFoam * 0.95);
        waterBody += vec3(0.05, 0.42, 0.38) * sss * 0.65 * (1.0 - night * 0.85) * (1.0 - uStormFactor * 0.7);

        // Diffuse sky/sun/moon illumination on water body
        float ndotl = max(dot(N, activeL), 0.0);
        vec3 litBody = waterBody * mix(0.45 + 0.72 * ndotl, 0.38 + 0.55 * ndotl, night);

        // Schlick Fresnel reflection (F0 = 0.02 for clear water)
        float ndotv = max(dot(N, V), 0.0);
        float fresnel = 0.02 + 0.98 * pow(1.0 - ndotv, 5.0);
        vec3 reflDir = reflect(-V, N);
        vec3 skyRefl = sampleSkyReflection(reflDir, L, Lm, night);
        skyRefl = mix(skyRefl, uFogColor * 0.85, uStormFactor * 0.52);

        vec3 color = mix(litBody, skyRefl, clamp(fresnel * 0.92, 0.04, 0.94));

        // Crisp GGX-inspired solar or lunar specular glint across wave facets (softened under overcast rain)
        vec3 H = normalize(activeL + V);
        float ndoth = max(dot(N, H), 0.0);
        float glintMask = 1.0 - uStormFactor * 0.72;
        float specTight = pow(ndoth, 420.0) * mix(5.2, 2.2, night);
        float specBroad = pow(ndoth, 46.0) * mix(0.52, 0.28, night);
        vec3 specTint = mix(vec3(1.25, 1.15, 0.96), vec3(0.68, 0.82, 1.12), night);
        color += specTint * (specTight + specBroad) * (0.35 + 0.65 * fresnel) * glintMask;

        // Animated shoreline surf foam + Gerstner crest whitecaps
        float foamNoise = texture(uMicroNormalMap, vWorldPos.xz * 0.045 + vec2(uTime * 0.02, -uTime * 0.015)).x;
        float shoreWave = sin(cleanDepth * 3.8 - uTime * 2.4 + foamNoise * 3.2) * 0.5 + 0.5;
        float shoreFoam = (1.0 - smoothstep(0.0, 2.2, cleanDepth)) * smoothstep(0.32, 0.78, shoreWave * 0.7 + foamNoise * 0.45);
        float crestFoam = vCrestFoam * smoothstep(0.35, 0.78, foamNoise);
        float totalFoam = clamp(shoreFoam * 0.75 + crestFoam * 0.65, 0.0, 0.88);
        vec3 foamDay = vec3(0.86, 0.92, 0.97) * (0.68 + 0.38 * ndotl);
        vec3 foamNight = vec3(0.24, 0.32, 0.45) * (0.55 + 0.45 * ndotl);
        color = mix(color, mix(foamDay, foamNight, night), totalFoam);

        // Match scene FogExp2 aerial perspective
        float fogArg = dist * uFogDensity;
        float fogFactor = clamp(1.0 - exp(-fogArg * fogArg), 0.0, 1.0);
        color = mix(color, uFogColor, fogFactor);

        // Smooth shoreline alpha feathering (0 at beach -> opaque in deeper water)
        float alpha = smoothstep(-0.15, 0.55, vDepth);
        alpha = max(alpha, totalFoam * 0.85 * smoothstep(-0.2, 0.1, vDepth));

        vec3 mapped = acesFilmic(color * 1.08);
        vec3 srgb = pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2));
        fragColor = vec4(srgb, clamp(alpha, 0.0, 1.0));
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(LAKE_CENTER_X, LAKE_LEVEL, LAKE_CENTER_Z);
  mesh.receiveShadow = false;
  mesh.renderOrder = 0;

  const update = (
    elapsed: number,
    fogDensity: number,
    fogColor: THREE.Color,
    nightFactor: number,
    stormFactor = 0,
  ) => {
    material.uniforms.uTime.value = elapsed;
    material.uniforms.uFogDensity.value = fogDensity;
    material.uniforms.uNightFactor.value = nightFactor;
    material.uniforms.uStormFactor.value = stormFactor;
    (material.uniforms.uFogColor.value as THREE.Color).copy(fogColor);
  };

  const dispose = () => {
    geo.dispose();
    material.dispose();
    microNormalMap.dispose();
  };

  return {
    mesh,
    material,
    sampleWave: sampleGerstnerWaveCpu,
    update,
    dispose,
  };
}
