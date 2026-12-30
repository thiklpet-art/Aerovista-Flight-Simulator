import * as THREE from 'three';

export interface GpuParticleSpawnParams {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  lifetime: number;
  gravity: number;
  drag: number;
  turbulence: number;
  sizeStart: number;
  sizeEnd: number;
  opacity: number;
  kind: 0 | 1 | 2 | 3; // 0 = volumetric smoke/contrail, 1 = fireball/afterburner, 2 = spark/ember, 3 = water spray
  colorStart: THREE.Color;
  colorEnd: THREE.Color;
  additive?: boolean;
}

class GpuParticlePool {
  public readonly points: THREE.Points;
  private readonly maxCount: number;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;

  private readonly posArr: Float32Array;
  private readonly velArr: Float32Array;
  private readonly timingArr: Float32Array;
  private readonly physArr: Float32Array;
  private readonly visArr: Float32Array;
  private readonly colStartArr: Float32Array;
  private readonly colEndArr: Float32Array;

  private readonly posAttr: THREE.BufferAttribute;
  private readonly velAttr: THREE.BufferAttribute;
  private readonly timingAttr: THREE.BufferAttribute;
  private readonly physAttr: THREE.BufferAttribute;
  private readonly visAttr: THREE.BufferAttribute;
  private readonly colStartAttr: THREE.BufferAttribute;
  private readonly colEndAttr: THREE.BufferAttribute;

  private cursor = 0;
  private dirty = false;

  constructor(
    maxCount: number,
    additive: boolean,
    sunDirection: THREE.Vector3,
    fogColor: THREE.Color,
  ) {
    this.maxCount = maxCount;
    this.posArr = new Float32Array(maxCount * 3);
    this.velArr = new Float32Array(maxCount * 3);
    this.timingArr = new Float32Array(maxCount * 2);
    this.physArr = new Float32Array(maxCount * 4);
    this.visArr = new Float32Array(maxCount * 4);
    this.colStartArr = new Float32Array(maxCount * 3);
    this.colEndArr = new Float32Array(maxCount * 3);

    // Initialize all particles as expired (spawnTime = -1000, lifetime = 0.001)
    for (let i = 0; i < maxCount; i++) {
      this.timingArr[i * 2] = -1000;
      this.timingArr[i * 2 + 1] = 0.001;
    }

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.posArr, 3);
    this.velAttr = new THREE.BufferAttribute(this.velArr, 3);
    this.timingAttr = new THREE.BufferAttribute(this.timingArr, 2);
    this.physAttr = new THREE.BufferAttribute(this.physArr, 4);
    this.visAttr = new THREE.BufferAttribute(this.visArr, 4);
    this.colStartAttr = new THREE.BufferAttribute(this.colStartArr, 3);
    this.colEndAttr = new THREE.BufferAttribute(this.colEndArr, 3);

    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.velAttr.setUsage(THREE.DynamicDrawUsage);
    this.timingAttr.setUsage(THREE.DynamicDrawUsage);
    this.physAttr.setUsage(THREE.DynamicDrawUsage);
    this.visAttr.setUsage(THREE.DynamicDrawUsage);
    this.colStartAttr.setUsage(THREE.DynamicDrawUsage);
    this.colEndAttr.setUsage(THREE.DynamicDrawUsage);

    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('aVelocity', this.velAttr);
    this.geometry.setAttribute('aTiming', this.timingAttr);
    this.geometry.setAttribute('aPhysics', this.physAttr);
    this.geometry.setAttribute('aVisual', this.visAttr);
    this.geometry.setAttribute('aColorStart', this.colStartAttr);
    this.geometry.setAttribute('aColorEnd', this.colEndAttr);

    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelScale: { value: 520 },
        uSunDir: { value: sunDirection.clone().normalize() },
        uFogColor: { value: fogColor.clone() },
        uFogDensity: { value: 0.00052 },
        uIsAdditive: { value: additive ? 1.0 : 0.0 },
      },
      vertexShader: /* glsl */ `
        in vec3 aVelocity;
        in vec2 aTiming;     // x: spawnTime, y: lifetime
        in vec4 aPhysics;    // x: gravityY, y: drag, z: turbulenceAmp, w: sizeStart
        in vec4 aVisual;     // x: sizeEnd, y: seed, z: opacity, w: kind
        in vec3 aColorStart;
        in vec3 aColorEnd;

        uniform float uTime;
        uniform float uPixelScale;

        out vec3 vColor;
        out float vAlpha;
        out float vSeed;
        out float vKind;
        out float vAgeNorm;
        out float vDist;

        void main() {
          float age = uTime - aTiming.x;
          float life = max(aTiming.y, 0.0001);

          if (age < 0.0 || age >= life) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            gl_PointSize = 0.0;
            vAlpha = 0.0;
            return;
          }

          float t = age / life;
          float gravity = aPhysics.x;
          float drag = max(aPhysics.y, 0.001);
          float turb = aPhysics.z;
          float sizeStart = aPhysics.w;
          float sizeEnd = aVisual.x;
          float seed = aVisual.y;

          // Exact analytical GPU-integrated exponential drag kinematics + gravity/buoyancy
          float expTerm = (1.0 - exp(-drag * age)) / drag;
          vec3 worldPos = position + aVelocity * expTerm;
          worldPos.y += 0.5 * gravity * age * age / (1.0 + drag * age * 0.45);

          // Procedural GPU curl-like 3D atmospheric turbulence drift
          if (turb > 0.001) {
            float phase = age * 1.45 + seed * 19.3;
            vec3 swirl = vec3(
              sin(phase * 1.13 + worldPos.y * 0.07),
              cos(phase * 0.87 + seed * 7.1) * 0.45,
              cos(phase * 1.29 + worldPos.x * 0.07)
            );
            worldPos += swirl * turb * t * (0.4 + 0.6 * t);
          }

          vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
          float viewDist = max(0.5, -mvPos.z);
          vDist = viewDist;

          // Smooth fade-in and fade-out envelope
          float fadeIn = smoothstep(0.0, 0.08, t);
          float fadeOut = 1.0 - smoothstep(0.45, 1.0, t);
          vAlpha = aVisual.z * fadeIn * fadeOut;

          // Age-interpolated color with slight mid-life boost for fireballs
          vColor = mix(aColorStart, aColorEnd, smoothstep(0.0, 0.92, t));
          vSeed = seed;
          vKind = aVisual.w;
          vAgeNorm = t;

          float worldSize = mix(sizeStart, sizeEnd, pow(t, 0.72));
          gl_PointSize = clamp((worldSize * uPixelScale) / viewDist, 1.5, 220.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;

        uniform vec3 uSunDir;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uIsAdditive;

        in vec3 vColor;
        in float vAlpha;
        in float vSeed;
        in float vKind;
        in float vAgeNorm;
        in float vDist;

        out vec4 fragColor;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float valueNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        void main() {
          if (vAlpha <= 0.004) discard;

          vec2 uv = gl_PointCoord - 0.5;
          float r = length(uv) * 2.0;
          if (r > 1.0) discard;

          // Rotate particle sprite cleanly on GPU by per-particle seed & age
          float ang = vSeed * 6.28318 + vAgeNorm * (vKind < 0.5 ? 1.2 : 0.4);
          float ca = cos(ang);
          float sa = sin(ang);
          vec2 ruv = vec2(uv.x * ca - uv.y * sa, uv.x * sa + uv.y * ca);

          float mask = 1.0;
          vec3 col = vColor;

          if (vKind > 1.5 && vKind < 2.5) {
            // Kind 2: Crisp glowing spark / ember with hot core
            mask = pow(max(0.0, 1.0 - r), 2.4);
            col *= 1.45 + (1.0 - r) * 1.4;
          } else if (vKind > 0.5 && vKind < 1.5) {
            // Kind 1: Turbulent plasma fireball / afterburner flare
            float n = valueNoise(ruv * 4.5 + vec2(vSeed * 13.7, vAgeNorm * 2.5));
            float n2 = valueNoise(ruv * 9.0 - vec2(vAgeNorm * 4.0, vSeed * 7.3));
            float turb = n * 0.65 + n2 * 0.35;
            mask = smoothstep(1.0, 0.14, r + (turb - 0.5) * 0.42);
            float core = pow(max(0.0, 1.0 - r), 2.2);
            col = mix(col, vec3(1.0, 0.96, 0.82), core * (1.0 - vAgeNorm * 0.7));
          } else {
            // Kind 0 (smoke/contrail) or Kind 3 (water spray): soft sunlit volumetric puff
            float n1 = valueNoise(ruv * 3.6 + vec2(vSeed * 17.1, vSeed * 5.3));
            float n2 = valueNoise(ruv * 7.4 + vec2(vAgeNorm * 1.6, vSeed * 11.7));
            float billow = n1 * 0.66 + n2 * 0.34;
            mask = smoothstep(1.0, 0.18, r + (billow - 0.48) * 0.48);

            // Pseudo-3D directional solar shading across puff hemisphere
            vec3 fakeNorm = normalize(vec3(uv.x * 1.6, -uv.y * 1.6, sqrt(max(0.05, 1.0 - r * r))));
            float sunShade = clamp(dot(fakeNorm, normalize(uSunDir)) * 0.5 + 0.5, 0.0, 1.0);
            float lit = mix(0.66, 1.14, sunShade);
            col *= lit;
          }

          float finalAlpha = vAlpha * mask;
          if (finalAlpha <= 0.005) discard;

          // Match scene FogExp2 aerial perspective
          float fogArg = vDist * uFogDensity;
          float fogFactor = clamp(1.0 - exp(-fogArg * fogArg), 0.0, 0.92);
          if (uIsAdditive > 0.5) {
            col *= (1.0 - fogFactor * 0.75);
          } else {
            col = mix(col, pow(clamp(uFogColor, 0.0, 1.0), vec3(1.0 / 2.2)), fogFactor);
          }

          fragColor = vec4(col, finalAlpha);
        }
      `,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 5 : 4;
  }

  public spawn(p: GpuParticleSpawnParams, currentTime: number): void {
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxCount;

    const i3 = idx * 3;
    const i2 = idx * 2;
    const i4 = idx * 4;

    this.posArr[i3] = p.x;
    this.posArr[i3 + 1] = p.y;
    this.posArr[i3 + 2] = p.z;

    this.velArr[i3] = p.vx;
    this.velArr[i3 + 1] = p.vy;
    this.velArr[i3 + 2] = p.vz;

    this.timingArr[i2] = currentTime;
    this.timingArr[i2 + 1] = p.lifetime;

    this.physArr[i4] = p.gravity;
    this.physArr[i4 + 1] = p.drag;
    this.physArr[i4 + 2] = p.turbulence;
    this.physArr[i4 + 3] = p.sizeStart;

    this.visArr[i4] = p.sizeEnd;
    this.visArr[i4 + 1] = Math.random();
    this.visArr[i4 + 2] = p.opacity;
    this.visArr[i4 + 3] = p.kind;

    this.colStartArr[i3] = p.colorStart.r;
    this.colStartArr[i3 + 1] = p.colorStart.g;
    this.colStartArr[i3 + 2] = p.colorStart.b;

    this.colEndArr[i3] = p.colorEnd.r;
    this.colEndArr[i3 + 1] = p.colorEnd.g;
    this.colEndArr[i3 + 2] = p.colorEnd.b;

    this.dirty = true;
  }

  public clearAll(): void {
    for (let i = 0; i < this.maxCount; i++) {
      this.timingArr[i * 2] = -1000;
      this.timingArr[i * 2 + 1] = 0.001;
    }
    this.timingAttr.needsUpdate = true;
    this.cursor = 0;
    this.dirty = false;
  }

  public update(
    currentTime: number,
    pixelScale: number,
    fogDensity: number,
    fogColor: THREE.Color,
  ): void {
    if (this.dirty) {
      this.posAttr.needsUpdate = true;
      this.velAttr.needsUpdate = true;
      this.timingAttr.needsUpdate = true;
      this.physAttr.needsUpdate = true;
      this.visAttr.needsUpdate = true;
      this.colStartAttr.needsUpdate = true;
      this.colEndAttr.needsUpdate = true;
      this.dirty = false;
    }
    this.material.uniforms.uTime.value = currentTime;
    this.material.uniforms.uPixelScale.value = pixelScale;
    this.material.uniforms.uFogDensity.value = fogDensity;
    (this.material.uniforms.uFogColor.value as THREE.Color).copy(fogColor);
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * Ambient GPU alpine sun-motes / atmospheric wind streaks that wrap continuously around the camera
 * completely on the GPU (zero CPU per-particle updates).
 */
class AmbientGpuDustField {
  public readonly points: THREE.Points;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;

  constructor(count: number) {
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      positions[i * 3] = Math.random();
      positions[i * 3 + 1] = Math.random();
      positions[i * 3 + 2] = Math.random();
      seeds[i] = Math.random();
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uBoxSize: { value: 140.0 },
        uPixelScale: { value: 480.0 },
      },
      vertexShader: /* glsl */ `
        in float aSeed;

        uniform float uTime;
        uniform vec3 uCenter;
        uniform float uBoxSize;
        uniform float uPixelScale;

        out float vAlpha;

        void main() {
          vec3 wind = vec3(uTime * 1.4, sin(uTime * 0.4 + aSeed * 12.0) * 1.2, uTime * 0.7);
          vec3 wrapped = mod(position * uBoxSize + wind - uCenter, uBoxSize);
          vec3 worldPos = uCenter - uBoxSize * 0.5 + wrapped;

          vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
          float dist = max(1.0, -mvPos.z);

          float edgeFade = 1.0 - smoothstep(uBoxSize * 0.34, uBoxSize * 0.5, length(worldPos - uCenter));
          float nearFade = smoothstep(3.0, 14.0, dist);
          float twinkle = 0.55 + 0.45 * sin(uTime * 2.2 + aSeed * 31.4);

          vAlpha = 0.22 * edgeFade * nearFade * twinkle;
          gl_PointSize = clamp(((0.22 + aSeed * 0.24) * uPixelScale) / dist, 1.2, 5.5);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        in float vAlpha;
        out vec4 fragColor;

        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          if (r > 1.0) discard;
          float soft = pow(1.0 - r, 2.2);
          fragColor = vec4(1.0, 0.96, 0.86, vAlpha * soft);
        }
      `,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }

  public update(elapsed: number, cameraPos: THREE.Vector3, pixelScale: number): void {
    this.material.uniforms.uTime.value = elapsed;
    (this.material.uniforms.uCenter.value as THREE.Vector3).copy(cameraPos);
    this.material.uniforms.uPixelScale.value = pixelScale;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

export class GpuParticleSystem {
  public readonly group: THREE.Group;
  private readonly alphaPool: GpuParticlePool;
  private readonly additivePool: GpuParticlePool;
  private readonly ambientDust: AmbientGpuDustField;
  private simTime = 0;

  constructor(sunDirection: THREE.Vector3, fogColorHex: number, isSoftwareGl: boolean) {
    this.group = new THREE.Group();
    const fogColor = new THREE.Color(fogColorHex);

    const alphaMax = isSoftwareGl ? 2200 : 5600;
    const additiveMax = isSoftwareGl ? 1400 : 3400;
    const dustCount = isSoftwareGl ? 260 : 650;

    this.alphaPool = new GpuParticlePool(alphaMax, false, sunDirection, fogColor);
    this.additivePool = new GpuParticlePool(additiveMax, true, sunDirection, fogColor);
    this.ambientDust = new AmbientGpuDustField(dustCount);

    this.group.add(this.ambientDust.points);
    this.group.add(this.alphaPool.points);
    this.group.add(this.additivePool.points);
  }

  public emit(params: GpuParticleSpawnParams): void {
    if (params.additive) {
      this.additivePool.spawn(params, this.simTime);
    } else {
      this.alphaPool.spawn(params, this.simTime);
    }
  }

  public reset(): void {
    this.alphaPool.clearAll();
    this.additivePool.clearAll();
  }

  public update(
    dt: number,
    cameraPos: THREE.Vector3,
    viewportHeightPx: number,
    cameraFovDeg: number,
    fogDensity: number,
    fogColor: THREE.Color,
  ): void {
    this.simTime += dt;
    const halfFovRad = THREE.MathUtils.degToRad(cameraFovDeg * 0.5);
    const pixelScale = viewportHeightPx / (2 * Math.tan(halfFovRad));

    this.alphaPool.update(this.simTime, pixelScale, fogDensity, fogColor);
    this.additivePool.update(this.simTime, pixelScale, fogDensity, fogColor);
    this.ambientDust.update(this.simTime, cameraPos, pixelScale);
  }

  public dispose(): void {
    this.alphaPool.dispose();
    this.additivePool.dispose();
    this.ambientDust.dispose();
  }
}
