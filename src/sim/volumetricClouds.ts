import * as THREE from 'three';

const NOISE_3D_SIZE = 48;
const WEATHER_SIZE = 128;

export const CLOUD_DECK_MIN_Y = 305;
export const CLOUD_DECK_MAX_Y = 585;

interface LowerCloudVolume {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  baseCenter: THREE.Vector3;
  halfSize: THREE.Vector3;
  densityScale: number;
  seedOffset: THREE.Vector3;
  driftSpeed: number;
}

export interface VolumetricCloudSystem {
  group: THREE.Group;
  update: (
    elapsed: number,
    cameraPos: THREE.Vector3,
    nightFactor: number,
    fogColor: THREE.Color,
    cloudCoverage: number,
    rainIntensity: number,
    lightningFlash: number,
  ) => void;
  sampleCloudImmersion: (pos: THREE.Vector3, elapsed: number, cloudCoverage: number) => number;
  dispose: () => void;
}

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hash3(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(seed, 1597334677);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1597334677);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function modInt(a: number, n: number): number {
  return ((a % n) + n) % n;
}

function remap(val: number, oldMin: number, oldMax: number, newMin: number, newMax: number): number {
  const t = (val - oldMin) / Math.max(1e-6, oldMax - oldMin);
  return newMin + t * (newMax - newMin);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Tileable 3D value noise with integer period `cells` along all 3 axes.
 */
function tileableValue3D(nx: number, ny: number, nz: number, cells: number, seed: number): number {
  const px = nx * cells;
  const py = ny * cells;
  const pz = nz * cells;

  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const iz = Math.floor(pz);

  const fx = fade(px - ix);
  const fy = fade(py - iy);
  const fz = fade(pz - iz);

  const x0 = modInt(ix, cells);
  const x1 = modInt(ix + 1, cells);
  const y0 = modInt(iy, cells);
  const y1 = modInt(iy + 1, cells);
  const z0 = modInt(iz, cells);
  const z1 = modInt(iz + 1, cells);

  const c000 = hash3(x0, y0, z0, seed);
  const c100 = hash3(x1, y0, z0, seed);
  const c010 = hash3(x0, y1, z0, seed);
  const c110 = hash3(x1, y1, z0, seed);
  const c001 = hash3(x0, y0, z1, seed);
  const c101 = hash3(x1, y0, z1, seed);
  const c011 = hash3(x0, y1, z1, seed);
  const c111 = hash3(x1, y1, z1, seed);

  const x00 = lerp(c000, c100, fx);
  const x10 = lerp(c010, c110, fx);
  const x01 = lerp(c001, c101, fx);
  const x11 = lerp(c011, c111, fx);

  return lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz);
}

/**
 * Tileable 3D inverted Worley cellular noise (1 = bright puffy billow center, 0 = crevice).
 */
function tileableWorley3D(nx: number, ny: number, nz: number, cells: number, seed: number): number {
  const px = nx * cells;
  const py = ny * cells;
  const pz = nz * cells;

  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const iz = Math.floor(pz);

  let minDistSq = 10.0;

  for (let dz = -1; dz <= 1; dz++) {
    const cz = modInt(iz + dz, cells);
    for (let dy = -1; dy <= 1; dy++) {
      const cy = modInt(iy + dy, cells);
      for (let dx = -1; dx <= 1; dx++) {
        const cx = modInt(ix + dx, cells);
        const jx = hash3(cx, cy, cz, seed);
        const jy = hash3(cx, cy, cz, seed + 101);
        const jz = hash3(cx, cy, cz, seed + 211);

        const vx = ix + dx + jx - px;
        const vy = iy + dy + jy - py;
        const vz = iz + dz + jz - pz;
        const dSq = vx * vx + vy * vy + vz * vz;
        if (dSq < minDistSq) {
          minDistSq = dSq;
        }
      }
    }
  }

  return clamp01(1.0 - Math.sqrt(minDistSq));
}

function tileableValue2D(nx: number, ny: number, cells: number, seed: number): number {
  const px = nx * cells;
  const py = ny * cells;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = fade(px - ix);
  const fy = fade(py - iy);

  const x0 = modInt(ix, cells);
  const x1 = modInt(ix + 1, cells);
  const y0 = modInt(iy, cells);
  const y1 = modInt(iy + 1, cells);

  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);

  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

/**
 * Generates a tileable 48x48x48 RGBA 3D Perlin-Worley texture for volumetric cloud sculpting.
 * R: Perlin-Worley main cumulus shape
 * G: Mid-frequency Worley billow detail
 * B: High-frequency wispy erosion detail
 * A: Soft turbulence / billowing curl variation
 */
function generateCloudNoise3D(): { texture: THREE.Data3DTexture; data: Uint8Array } {
  const size = NOISE_3D_SIZE;
  const data = new Uint8Array(size * size * size * 4);
  let ptr = 0;

  for (let z = 0; z < size; z++) {
    const nz = z / size;
    for (let y = 0; y < size; y++) {
      const ny = y / size;
      for (let x = 0; x < size; x++) {
        const nx = x / size;

        // Multi-octave tileable Perlin/value FBM
        const p1 = tileableValue3D(nx, ny, nz, 4, 17);
        const p2 = tileableValue3D(nx, ny, nz, 8, 53);
        const p3 = tileableValue3D(nx, ny, nz, 16, 97);
        const perlinFbm = p1 * 0.58 + p2 * 0.28 + p3 * 0.14;

        // Multi-octave tileable Worley billows (cauliflower puffs)
        const w4 = tileableWorley3D(nx, ny, nz, 4, 131);
        const w8 = tileableWorley3D(nx, ny, nz, 8, 199);
        const w12 = tileableWorley3D(nx, ny, nz, 12, 277);
        const worleyFbm = w4 * 0.625 + w8 * 0.25 + w12 * 0.125;

        // Schneider / Nubis Perlin-Worley blend for authentic volumetric cumulus
        const perlinWorley = clamp01(remap(perlinFbm, (1.0 - worleyFbm) * 0.62, 1.0, 0.0, 1.0));
        const midWorley = clamp01(w8 * 0.65 + w12 * 0.35);
        const highDetail = clamp01(w12 * 0.65 + p3 * 0.35);
        const curlMix = clamp01(tileableValue3D(nx, ny, nz, 6, 353) * 0.65 + p2 * 0.35);

        data[ptr++] = Math.round(perlinWorley * 255);
        data[ptr++] = Math.round(midWorley * 255);
        data[ptr++] = Math.round(highDetail * 255);
        data[ptr++] = Math.round(curlMix * 255);
      }
    }
  }

  const texture = new THREE.Data3DTexture(data, size, size, size);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.wrapR = THREE.RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;

  return { texture, data };
}

/**
 * Generates a tileable 128x128 2D weather map controlling macro cloud coverage,
 * cloud-top height (fair-weather cumulus vs towering congestus), and optical density.
 */
function generateWeatherMap(): { texture: THREE.DataTexture; data: Uint8Array } {
  const size = WEATHER_SIZE;
  const data = new Uint8Array(size * size * 4);
  let ptr = 0;

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;

      // Macro coverage with clear blue sky corridors & rich cumulus clusters
      const c1 = tileableValue2D(nx, ny, 3, 41);
      const c2 = tileableValue2D(nx, ny, 6, 89);
      const c3 = tileableValue2D(nx, ny, 12, 173);
      const rawCov = c1 * 0.54 + c2 * 0.31 + c3 * 0.15;
      const coverage = clamp01(remap(rawCov, 0.28, 0.82, 0.0, 1.0));

      // Cloud type / height (taller billowing tops in dense bands)
      const h1 = tileableValue2D(nx, ny, 4, 239);
      const h2 = tileableValue2D(nx, ny, 8, 317);
      const cloudHeight = clamp01(h1 * 0.65 + h2 * 0.35);

      // Local optical thickness
      const d1 = tileableValue2D(nx, ny, 5, 409);
      const density = clamp01(0.55 + d1 * 0.45);

      // Soft cirrus/anvil halo
      const w1 = tileableValue2D(nx, ny, 7, 521);

      data[ptr++] = Math.round(coverage * 255);
      data[ptr++] = Math.round(cloudHeight * 255);
      data[ptr++] = Math.round(density * 255);
      data[ptr++] = Math.round(w1 * 255);
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;

  return { texture, data };
}

// Shared GLSL3 helper functions for physically inspired volumetric cloud lighting
const SHARED_CLOUD_GLSL = /* glsl */ `
const float PI = 3.14159265359;

float remapClamped(float v, float lo1, float hi1, float lo2, float hi2) {
  float t = clamp((v - lo1) / max(0.0001, hi1 - lo1), 0.0, 1.0);
  return mix(lo2, hi2, t);
}

// Henyey-Greenstein phase function
float hgPhase(float cosTheta, float g) {
  float g2 = g * g;
  float denom = max(0.0001, 1.0 + g2 - 2.0 * g * cosTheta);
  return (1.0 - g2) / (4.0 * PI * pow(denom, 1.5));
}

// Dual-lobe phase: radiant silver lining toward sun + soft backlit glow + isotropic fill
float dualLobePhase(float cosTheta) {
  float forwardLobe = hgPhase(cosTheta, 0.72);
  float midForward = hgPhase(cosTheta, 0.28);
  float backLobe = hgPhase(cosTheta, -0.24);
  return mix(backLobe, mix(midForward, forwardLobe, 0.58), 0.72) * 3.1 + 0.24;
}

// Interleaved gradient noise for flicker-free sub-step ray jitter
float interleavedGradientNoise(vec2 fragCoord) {
  return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
}

// Smooth filmic curve + sRGB encoding to harmonize with Three.js ACESFilmic renderer
vec3 encodeCloudColor(vec3 col) {
  col = (col * (2.45 * col + 0.04)) / (col * (2.38 * col + 0.58) + 0.14);
  return pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
}
`;

function createCloudDeckMaterial(
  noise3D: THREE.Data3DTexture,
  weatherMap: THREE.DataTexture,
  sunDirection: THREE.Vector3,
  fogColor: THREE.Color,
  isSoftwareGl: boolean,
): THREE.ShaderMaterial {
  const maxSteps = isSoftwareGl ? 20 : 42;
  const lightSteps = isSoftwareGl ? 3 : 5;

  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    uniforms: {
      uNoise3D: { value: noise3D },
      uWeatherMap: { value: weatherMap },
      uTime: { value: 0 },
      uSunDir: { value: sunDirection.clone().normalize() },
      uFogColor: { value: fogColor.clone() },
      uMinY: { value: CLOUD_DECK_MIN_Y },
      uMaxY: { value: CLOUD_DECK_MAX_Y },
      uMaxDist: { value: 3000.0 },
      uFogDensity: { value: 0.00052 },
      uNightFactor: { value: 0.0 },
      uCloudCoverage: { value: 0.48 },
      uStormFactor: { value: 0.0 },
      uLightningFlash: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      out vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      precision highp sampler3D;

      uniform sampler3D uNoise3D;
      uniform sampler2D uWeatherMap;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uMinY;
      uniform float uMaxY;
      uniform float uMaxDist;
      uniform float uFogDensity;
      uniform float uNightFactor;
      uniform float uCloudCoverage;
      uniform float uStormFactor;
      uniform float uLightningFlash;

      in vec3 vWorldPos;
      out vec4 fragColor;

      ${SHARED_CLOUD_GLSL}

      const int MAX_STEPS = ${maxSteps};
      const int LIGHT_STEPS = ${lightSteps};

      float sampleDeckDensity(vec3 p, float heightFrac) {
        if (uCloudCoverage < 0.015) return 0.0;

        // Gentle wind advection across the alpine valley (faster under storm winds)
        float windBoost = 1.0 + uStormFactor * 0.95;
        vec2 wind = vec2(uTime * 6.5 * windBoost, uTime * 2.4 * windBoost);
        vec2 weatherUv = (p.xz + wind) * 0.000235 + vec2(0.18, 0.31);
        vec4 weather = texture(uWeatherMap, weatherUv);

        // Smooth piecewise coverage mapping: 0 = Clear, 0.5 = Scenic Scattered, 1.0 = Thick Overcast
        float covLow = max(0.0, weather.r - (1.0 - uCloudCoverage * 2.0) * 0.85);
        float covHigh = clamp(mix(weather.r, weather.r * 0.42 + 0.72, (uCloudCoverage - 0.5) * 2.0), 0.0, 1.0);
        float coverage = uCloudCoverage < 0.5 ? covLow : covHigh;

        float topHeight = mix(0.46, 0.98, clamp(weather.g + uStormFactor * 0.22 + max(0.0, uCloudCoverage - 0.5) * 0.25, 0.0, 1.0));
        float localDensity = weather.b * (1.0 + uStormFactor * 0.38 + max(0.0, uCloudCoverage - 0.55) * 0.35);

        if (coverage < 0.05 || heightFrac > topHeight) {
          return 0.0;
        }

        // Classic cumulus vertical profile: flat condensation base + rounded billowing crown
        float bottomGrad = smoothstep(0.0, 0.16, heightFrac);
        float topGrad = smoothstep(topHeight, max(0.22, topHeight - 0.34), heightFrac);
        float heightProfile = bottomGrad * topGrad;
        if (heightProfile <= 0.001) return 0.0;

        // Low-frequency Perlin-Worley base cloud shape
        vec3 baseUv = (p + vec3(wind.x, uTime * 1.1, wind.y)) * 0.00155;
        vec4 baseNoise = texture(uNoise3D, baseUv);
        float baseShape = baseNoise.r * 0.68 + baseNoise.g * 0.22 + baseNoise.a * 0.10;

        // Carve coverage threshold with vertical profile
        float cloudBase = remapClamped(baseShape * heightProfile, 1.0 - coverage * 0.90, 1.0, 0.0, 1.0);
        if (cloudBase <= 0.002) return 0.0;

        // High-frequency Worley billow erosion around cloud edges
        vec3 detailUv = (p + vec3(wind.x * 1.35, -uTime * 1.6, wind.y * 1.25)) * 0.0046;
        vec4 detailNoise = texture(uNoise3D, detailUv);
        float detailFbm = detailNoise.g * 0.58 + detailNoise.b * 0.42;
        float erosion = mix(detailFbm, 1.0 - detailFbm, clamp(heightFrac * 1.15, 0.0, 1.0));

        float finalDensity = remapClamped(cloudBase, erosion * mix(0.34, 0.22, uStormFactor), 1.0, 0.0, 1.0);
        return finalDensity * localDensity * 0.032;
      }

      float marchDeckSunShadow(vec3 p, float slabHeight) {
        float opticalDepth = 0.0;
        float stepLen = 28.0;
        vec3 samplePos = p;

        for (int i = 0; i < LIGHT_STEPS; i++) {
          samplePos += uSunDir * stepLen;
          float hFrac = (samplePos.y - uMinY) / slabHeight;
          if (hFrac >= 1.0 || hFrac <= 0.0) break;
          opticalDepth += sampleDeckDensity(samplePos, hFrac) * stepLen;
          stepLen *= 1.48;
        }
        return opticalDepth;
      }

      void main() {
        vec3 rayOrigin = cameraPosition;
        vec3 rayDir = normalize(vWorldPos - cameraPosition);

        // Analytical horizontal slab intersection: y in [uMinY, uMaxY]
        float tStart = 0.0;
        float tEnd = uMaxDist;

        if (abs(rayDir.y) > 0.0001) {
          float t1 = (uMinY - rayOrigin.y) / rayDir.y;
          float t2 = (uMaxY - rayOrigin.y) / rayDir.y;
          float tNear = min(t1, t2);
          float tFar = max(t1, t2);
          if (tFar <= 0.0) discard;
          tStart = max(0.0, tNear);
          tEnd = min(uMaxDist, tFar);
        } else {
          if (rayOrigin.y < uMinY || rayOrigin.y > uMaxY) discard;
          tStart = 0.0;
          tEnd = uMaxDist;
        }

        if (tEnd <= tStart + 1.0) discard;

        // Limit raymarch travel span for crisp step density near grazing horizon angles
        float marchDist = min(tEnd - tStart, 2100.0);
        float stepSize = marchDist / float(MAX_STEPS);
        float jitter = interleavedGradientNoise(gl_FragCoord.xy);
        float t = tStart + jitter * stepSize;

        float slabHeight = uMaxY - uMinY;
        float cosTheta = dot(rayDir, uSunDir);
        float phase = dualLobePhase(cosTheta);

        float night = clamp(uNightFactor, 0.0, 1.0);
        float storm = clamp(uStormFactor, 0.0, 1.0);
        vec3 sunColor = mix(vec3(1.42, 1.33, 1.18), vec3(0.24, 0.34, 0.56), night);
        sunColor = mix(sunColor, mix(vec3(0.42, 0.47, 0.55), vec3(0.10, 0.14, 0.24), night), storm * 0.78);
        vec3 skyTopAmbient = mix(vec3(0.70, 0.84, 1.04), vec3(0.055, 0.095, 0.18), night);
        skyTopAmbient = mix(skyTopAmbient, mix(vec3(0.32, 0.38, 0.46), vec3(0.035, 0.055, 0.10), night), storm * 0.75);
        vec3 skyBottomAmbient = mix(vec3(0.36, 0.48, 0.65), vec3(0.018, 0.032, 0.068), night);
        skyBottomAmbient = mix(skyBottomAmbient, mix(vec3(0.12, 0.15, 0.21), vec3(0.010, 0.016, 0.032), night), storm * 0.82);

        vec3 accumLight = vec3(0.0);
        float transmittance = 1.0;
        float weightedDist = 0.0;
        float totalWeight = 0.0;

        for (int i = 0; i < MAX_STEPS; i++) {
          if (transmittance < 0.02 || t > tStart + marchDist) break;

          vec3 p = rayOrigin + rayDir * t;
          float hFrac = (p.y - uMinY) / slabHeight;

          if (hFrac >= 0.0 && hFrac <= 1.0) {
            float density = sampleDeckDensity(p, hFrac);

            if (density > 0.00025) {
              float sunOptDepth = marchDeckSunShadow(p, slabHeight);

              // Dual-octave multi-scattering + Beer-Powder edge contrast
              float directTrans = exp(-sunOptDepth * 1.15);
              float multiScatter = exp(-sunOptDepth * 0.28) * 0.42;
              float powder = mix(1.0, 1.0 - exp(-density * 62.0), 0.34);
              vec3 directLight = sunColor * (directTrans * phase * powder + multiScatter * 0.92);

              // Vertical ambient gradient: crisp ivory crowns, cool blue-slate bases (brooding slate in storms)
              vec3 ambientLight = mix(skyBottomAmbient, skyTopAmbient, smoothstep(0.05, 0.88, hFrac));
              ambientLight *= mix(0.66, 1.08, exp(-sunOptDepth * 0.22));
              // Internal sheet-lightning illumination glowing through storm cloud bellies
              vec3 lightningGlow = vec3(0.72, 0.86, 1.18) * uLightningFlash * (1.25 - hFrac * 0.65);

              vec3 stepLuminance = directLight + ambientLight + lightningGlow;
              float stepTrans = exp(-density * stepSize * 1.35);

              float alphaContrib = transmittance * (1.0 - stepTrans);
              accumLight += alphaContrib * stepLuminance;
              weightedDist += alphaContrib * t;
              totalWeight += alphaContrib;
              transmittance *= stepTrans;
            }
          }

          t += stepSize;
        }

        float alpha = 1.0 - transmittance;
        if (alpha < 0.008) discard;

        vec3 cloudColor = accumLight / max(alpha, 0.0001);
        float avgDist = weightedDist / max(totalWeight, 0.0001);

        // Smooth aerial perspective fog + horizon melt so clouds fade naturally into the sky
        float fogArg = avgDist * uFogDensity * 0.78;
        float fogFactor = clamp(1.0 - exp(-fogArg * fogArg), 0.0, 0.82);
        cloudColor = mix(cloudColor, uFogColor * 1.08, fogFactor);

        float distFade = smoothstep(uMaxDist, uMaxDist * 0.56, avgDist);
        alpha *= distFade;

        if (alpha < 0.006) discard;
        fragColor = vec4(encodeCloudColor(cloudColor), alpha);
      }
    `,
  });
}

function createLowerCumulusMaterial(
  noise3D: THREE.Data3DTexture,
  sunDirection: THREE.Vector3,
  fogColor: THREE.Color,
  boxCenter: THREE.Vector3,
  boxHalfSize: THREE.Vector3,
  densityScale: number,
  seedOffset: THREE.Vector3,
  isSoftwareGl: boolean,
): THREE.ShaderMaterial {
  const maxSteps = isSoftwareGl ? 14 : 26;
  const lightSteps = isSoftwareGl ? 3 : 4;

  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    uniforms: {
      uNoise3D: { value: noise3D },
      uTime: { value: 0 },
      uSunDir: { value: sunDirection.clone().normalize() },
      uFogColor: { value: fogColor.clone() },
      uBoxCenter: { value: boxCenter.clone() },
      uBoxHalfSize: { value: boxHalfSize.clone() },
      uDensityScale: { value: densityScale },
      uSeedOffset: { value: seedOffset.clone() },
      uFogDensity: { value: 0.00052 },
      uNightFactor: { value: 0.0 },
      uStormFactor: { value: 0.0 },
      uLightningFlash: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      out vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      precision highp sampler3D;

      uniform sampler3D uNoise3D;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform vec3 uBoxCenter;
      uniform vec3 uBoxHalfSize;
      uniform float uDensityScale;
      uniform vec3 uSeedOffset;
      uniform float uFogDensity;
      uniform float uNightFactor;
      uniform float uStormFactor;
      uniform float uLightningFlash;

      in vec3 vWorldPos;
      out vec4 fragColor;

      ${SHARED_CLOUD_GLSL}

      const int MAX_STEPS = ${maxSteps};
      const int LIGHT_STEPS = ${lightSteps};

      vec2 intersectAABB(vec3 ro, vec3 rd, vec3 boxMin, vec3 boxMax) {
        vec3 invRd = 1.0 / (rd + vec3(1e-7));
        vec3 t0 = (boxMin - ro) * invRd;
        vec3 t1 = (boxMax - ro) * invRd;
        vec3 tmin = min(t0, t1);
        vec3 tmax = max(t0, t1);
        float tNear = max(max(tmin.x, tmin.y), tmin.z);
        float tFar = min(min(tmax.x, tmax.y), tmax.z);
        return vec2(tNear, tFar);
      }

      float sampleVolumeDensity(vec3 p, out float outHeightFrac) {
        // Normalized coordinates inside [-1, 1]^3
        vec3 q = (p - uBoxCenter) / uBoxHalfSize;
        outHeightFrac = clamp(q.y * 0.5 + 0.5, 0.0, 1.0);

        if (abs(q.x) > 0.99 || abs(q.y) > 0.99 || abs(q.z) > 0.99) {
          return 0.0;
        }

        // Sculpted multi-lobe cumulus envelope: flat base, towering central crown, flanking shoulders
        float yLobe = q.y < -0.15 ? (q.y + 0.15) * 1.48 - 0.15 : q.y;
        float mainEllipsoid = length(vec3(q.x * 1.05, yLobe * 1.15 - 0.08, q.z * 1.05));
        float lobeA = length(vec3((q.x - 0.34) * 1.45, (yLobe + 0.12) * 1.45, (q.z - 0.18) * 1.45));
        float lobeB = length(vec3((q.x + 0.36) * 1.42, (yLobe + 0.16) * 1.42, (q.z + 0.22) * 1.42));
        float crown = length(vec3((q.x - 0.05) * 1.55, (q.y - 0.26) * 1.38, (q.z + 0.06) * 1.55));

        float shapeDist = min(min(mainEllipsoid, crown), min(lobeA, lobeB));
        float envelope = smoothstep(0.95, 0.22, shapeDist);

        // Soft box edge fade to guarantee zero rectangular boundary artifacts
        vec3 boxFadeVec = smoothstep(vec3(0.98), vec3(0.76), abs(q));
        float boxFade = boxFadeVec.x * boxFadeVec.y * boxFadeVec.z;
        envelope *= boxFade;

        if (envelope <= 0.002) return 0.0;

        // 3D Perlin-Worley billowing detail anchored to moving cloud center with slow internal boiling
        vec3 localP = p - uBoxCenter;
        vec3 boil = vec3(uTime * 0.010, uTime * 0.007, uTime * 0.005);
        vec3 uv1 = (localP * 0.0044) + uSeedOffset + boil;
        vec4 n1 = texture(uNoise3D, uv1);
        float baseFbm = n1.r * 0.64 + n1.g * 0.26 + n1.a * 0.10;

        vec3 uv2 = (localP * 0.0110) + uSeedOffset * 1.7 - boil * 1.6;
        vec4 n2 = texture(uNoise3D, uv2);
        float erode = n2.g * 0.55 + n2.b * 0.45;

        float sculpted = remapClamped(envelope * 0.82 + baseFbm * 0.58 - 0.34, erode * 0.36, 1.0, 0.0, 1.0);
        return sculpted * uDensityScale * 0.046;
      }

      float marchVolumeSunShadow(vec3 p) {
        float opticalDepth = 0.0;
        float stepLen = 14.0;
        vec3 sp = p;
        float hDummy = 0.5;

        for (int i = 0; i < LIGHT_STEPS; i++) {
          sp += uSunDir * stepLen;
          opticalDepth += sampleVolumeDensity(sp, hDummy) * stepLen;
          stepLen *= 1.45;
        }
        return opticalDepth;
      }

      void main() {
        vec3 rayOrigin = cameraPosition;
        vec3 rayDir = normalize(vWorldPos - cameraPosition);

        vec3 boxMin = uBoxCenter - uBoxHalfSize;
        vec3 boxMax = uBoxCenter + uBoxHalfSize;
        vec2 hit = intersectAABB(rayOrigin, rayDir, boxMin, boxMax);

        float tStart = max(0.0, hit.x);
        float tEnd = hit.y;
        if (tEnd <= tStart + 0.2) discard;

        float marchLen = tEnd - tStart;
        float stepSize = marchLen / float(MAX_STEPS);
        float jitter = interleavedGradientNoise(gl_FragCoord.xy);
        float t = tStart + jitter * stepSize;

        float cosTheta = dot(rayDir, uSunDir);
        float phase = dualLobePhase(cosTheta);

        float night = clamp(uNightFactor, 0.0, 1.0);
        float storm = clamp(uStormFactor, 0.0, 1.0);
        vec3 sunColor = mix(vec3(1.44, 1.35, 1.20), vec3(0.26, 0.36, 0.58), night);
        sunColor = mix(sunColor, mix(vec3(0.42, 0.48, 0.56), vec3(0.11, 0.15, 0.25), night), storm * 0.78);
        vec3 skyTopAmbient = mix(vec3(0.72, 0.86, 1.05), vec3(0.06, 0.10, 0.19), night);
        skyTopAmbient = mix(skyTopAmbient, mix(vec3(0.32, 0.38, 0.47), vec3(0.036, 0.058, 0.10), night), storm * 0.75);
        vec3 skyBottomAmbient = mix(vec3(0.38, 0.50, 0.68), vec3(0.02, 0.036, 0.072), night);
        skyBottomAmbient = mix(skyBottomAmbient, mix(vec3(0.13, 0.16, 0.22), vec3(0.011, 0.018, 0.035), night), storm * 0.82);

        vec3 accumLight = vec3(0.0);
        float transmittance = 1.0;
        float weightedDist = 0.0;
        float totalWeight = 0.0;

        for (int i = 0; i < MAX_STEPS; i++) {
          if (transmittance < 0.02 || t > tEnd) break;

          vec3 p = rayOrigin + rayDir * t;
          float hFrac = 0.5;
          float density = sampleVolumeDensity(p, hFrac);

          if (density > 0.0003) {
            float sunOptDepth = marchVolumeSunShadow(p);

            float directTrans = exp(-sunOptDepth * 1.18);
            float multiScatter = exp(-sunOptDepth * 0.26) * 0.46;
            float powder = mix(1.0, 1.0 - exp(-density * 52.0), 0.36);
            vec3 directLight = sunColor * (directTrans * phase * powder + multiScatter * 0.94);

            vec3 ambientLight = mix(skyBottomAmbient, skyTopAmbient, smoothstep(0.05, 0.92, hFrac));
            ambientLight *= mix(0.68, 1.10, exp(-sunOptDepth * 0.22));
            vec3 lightningGlow = vec3(0.68, 0.82, 1.15) * uLightningFlash * (1.15 - hFrac * 0.55);

            vec3 stepLuminance = directLight + ambientLight + lightningGlow;
            float stepTrans = exp(-density * stepSize * 1.32);

            float alphaContrib = transmittance * (1.0 - stepTrans);
            accumLight += alphaContrib * stepLuminance;
            weightedDist += alphaContrib * t;
            totalWeight += alphaContrib;
            transmittance *= stepTrans;
          }

          t += stepSize;
        }

        float alpha = 1.0 - transmittance;
        if (alpha < 0.008) discard;

        vec3 cloudColor = accumLight / max(alpha, 0.0001);
        float avgDist = weightedDist / max(totalWeight, 0.0001);

        // Soft near-camera fade when flying right inside a cloud so wisps part gently
        float nearFade = smoothstep(1.5, 16.0, avgDist);
        alpha *= mix(0.45, 1.0, nearFade);

        // Aerial perspective matching scene FogExp2
        float fogArg = avgDist * uFogDensity * 0.85;
        float fogFactor = clamp(1.0 - exp(-fogArg * fogArg), 0.0, 0.86);
        cloudColor = mix(cloudColor, uFogColor * 1.08, fogFactor);

        float farFade = smoothstep(3200.0, 2100.0, avgDist);
        alpha *= farFade;

        if (alpha < 0.006) discard;
        fragColor = vec4(encodeCloudColor(cloudColor), alpha);
      }
    `,
  });
}

function sampleWeatherCoverageCpu(weatherData: Uint8Array, wx: number, wz: number, elapsed: number): number {
  const windX = elapsed * 6.5;
  const windZ = elapsed * 2.4;
  let u = (wx + windX) * 0.000235 + 0.18;
  let v = (wz + windZ) * 0.000235 + 0.31;
  u = ((u % 1) + 1) % 1;
  v = ((v % 1) + 1) % 1;

  const ix = Math.min(WEATHER_SIZE - 1, Math.floor(u * WEATHER_SIZE));
  const iy = Math.min(WEATHER_SIZE - 1, Math.floor(v * WEATHER_SIZE));
  return weatherData[(iy * WEATHER_SIZE + ix) * 4] / 255;
}

function sampleNoise3DCpu(noiseData: Uint8Array, x: number, y: number, z: number): number {
  const u = ((x % 1) + 1) % 1;
  const v = ((y % 1) + 1) % 1;
  const w = ((z % 1) + 1) % 1;
  const ix = Math.min(NOISE_3D_SIZE - 1, Math.floor(u * NOISE_3D_SIZE));
  const iy = Math.min(NOISE_3D_SIZE - 1, Math.floor(v * NOISE_3D_SIZE));
  const iz = Math.min(NOISE_3D_SIZE - 1, Math.floor(w * NOISE_3D_SIZE));
  return noiseData[((iz * NOISE_3D_SIZE + iy) * NOISE_3D_SIZE + ix) * 4] / 255;
}

export function createVolumetricCloudSystem(
  sunDirection: THREE.Vector3,
  fogColorHex: number,
  isSoftwareGl: boolean,
): VolumetricCloudSystem {
  const group = new THREE.Group();
  const fogColor = new THREE.Color(fogColorHex);

  const { texture: noise3D, data: noiseData } = generateCloudNoise3D();
  const { texture: weatherMap, data: weatherData } = generateWeatherMap();

  // 1. High-altitude infinite-scrolling 3D raymarched volumetric cloud deck (305m .. 585m)
  // Cylinder radius 3050m guarantees uniform distance inside camera.far (4200m) in all 360° directions
  const deckHeight = CLOUD_DECK_MAX_Y - CLOUD_DECK_MIN_Y;
  const deckGeo = new THREE.CylinderGeometry(3050, 3050, deckHeight, 48, 1, false);
  const deckMat = createCloudDeckMaterial(noise3D, weatherMap, sunDirection, fogColor, isSoftwareGl);
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.position.set(0, (CLOUD_DECK_MIN_Y + CLOUD_DECK_MAX_Y) * 0.5, 0);
  deckMesh.frustumCulled = false;
  deckMesh.renderOrder = 1;
  group.add(deckMesh);

  // 2. Sculpted fly-through volumetric cumulus cloud volumes around the alpine valley & mountains
  const sharedBoxGeo = new THREE.BoxGeometry(2, 2, 2);
  const lowerClouds: LowerCloudVolume[] = [];
  const rand = createSeededRandom(4207);

  // Hand-curated scenic hero cumulus clouds + procedural ring of valley/mountain billows
  const heroPlacements: Array<[number, number, number, number, number, number]> = [
    // [x, y, z, halfW, halfH, halfD]
    [-260, 178, -680, 135, 56, 120],
    [340, 192, -980, 165, 66, 145],
    [760, 165, -420, 145, 58, 130],
    [520, 215, 360, 155, 62, 140],
    [-460, 185, 420, 150, 60, 135],
    [-740, 228, -220, 175, 68, 150],
    [120, 220, -1480, 185, 72, 155],
    [-860, 245, -1180, 190, 74, 165],
    [980, 232, -1080, 175, 68, 155],
    [920, 210, 820, 165, 64, 145],
    [-220, 198, 1120, 170, 66, 150],
    [-1120, 255, 760, 195, 76, 165],
    [1240, 248, -120, 185, 72, 160],
    [-1280, 238, -680, 180, 70, 155],
    [40, 162, 820, 125, 50, 115],
    [-580, 212, -1620, 175, 68, 150],
    [680, 242, -1680, 185, 74, 155],
    [1380, 260, 560, 190, 72, 165],
    [-1360, 264, 180, 185, 72, 155],
    [220, 248, 1520, 175, 70, 155],
  ];

  for (let i = 0; i < heroPlacements.length; i++) {
    const [x, y, z, hw, hh, hd] = heroPlacements[i];
    const baseCenter = new THREE.Vector3(x, y, z);
    const halfSize = new THREE.Vector3(hw, hh, hd);
    const densityScale = 0.88 + rand() * 0.34;
    const seedOffset = new THREE.Vector3(rand() * 3.0, rand() * 3.0, rand() * 3.0);
    const driftSpeed = 3.2 + rand() * 2.8;

    const mat = createLowerCumulusMaterial(
      noise3D,
      sunDirection,
      fogColor,
      baseCenter,
      halfSize,
      densityScale,
      seedOffset,
      isSoftwareGl,
    );

    const mesh = new THREE.Mesh(sharedBoxGeo, mat);
    mesh.position.copy(baseCenter);
    mesh.scale.copy(halfSize);
    mesh.renderOrder = 2;
    group.add(mesh);

    lowerClouds.push({
      mesh,
      material: mat,
      baseCenter,
      halfSize,
      densityScale,
      seedOffset,
      driftSpeed,
    });
  }

  const update = (
    elapsed: number,
    cameraPos: THREE.Vector3,
    nightFactor: number,
    liveFogColor: THREE.Color,
    cloudCoverage: number,
    rainIntensity: number,
    lightningFlash: number,
  ) => {
    const cov = clamp01(cloudCoverage);
    const storm = clamp01(rainIntensity * 0.85 + Math.max(0, cov - 0.7) * 0.45);

    // Anchor upper volumetric cloud deck box horizontally to camera so it seamlessly covers the entire sky
    deckMesh.visible = cov > 0.015;
    deckMesh.position.x = cameraPos.x;
    deckMesh.position.z = cameraPos.z;
    deckMat.uniforms.uTime.value = elapsed;
    deckMat.uniforms.uNightFactor.value = nightFactor;
    deckMat.uniforms.uCloudCoverage.value = cov;
    deckMat.uniforms.uStormFactor.value = storm;
    deckMat.uniforms.uLightningFlash.value = lightningFlash;
    (deckMat.uniforms.uFogColor.value as THREE.Color).copy(liveFogColor);

    // Gentle alpine wind drift + progressive reveal of sculpted fly-through cumulus volumes by cloudCoverage
    for (let i = 0; i < lowerClouds.length; i++) {
      const c = lowerClouds[i];
      // Stagger each cumulus cloud's appearance across 0.04 .. 0.72 coverage so slider feels super smooth
      const revealThreshold = (i / lowerClouds.length) * 0.62 + 0.04;
      const revealFactor = clamp01((cov - revealThreshold) / 0.16);
      c.mesh.visible = revealFactor > 0.02;
      if (!c.mesh.visible) continue;

      const curX = c.baseCenter.x + Math.sin(elapsed * 0.011 + i * 0.7) * 95;
      const curZ = c.baseCenter.z + Math.cos(elapsed * 0.0085 + i * 1.1) * 58;
      c.mesh.position.set(curX, c.baseCenter.y, curZ);
      (c.material.uniforms.uBoxCenter.value as THREE.Vector3).set(curX, c.baseCenter.y, curZ);
      c.material.uniforms.uTime.value = elapsed;
      c.material.uniforms.uNightFactor.value = nightFactor;
      c.material.uniforms.uDensityScale.value = c.densityScale * revealFactor * (0.78 + cov * 0.55);
      c.material.uniforms.uStormFactor.value = storm;
      c.material.uniforms.uLightningFlash.value = lightningFlash;
      (c.material.uniforms.uFogColor.value as THREE.Color).copy(liveFogColor);
    }
  };

  /**
   * Computes an approximate 0..1 immersion factor when the camera flies right through
   * either a lower sculpted cumulus cloud or the main upper cloud deck.
   */
  const sampleCloudImmersion = (pos: THREE.Vector3, elapsed: number, cloudCoverage: number): number => {
    const covParam = clamp01(cloudCoverage);
    if (covParam < 0.02) return 0;

    let immersion = 0;

    // 1. Check upper volumetric cloud deck
    if (pos.y > CLOUD_DECK_MIN_Y && pos.y < CLOUD_DECK_MAX_Y) {
      const hFrac = (pos.y - CLOUD_DECK_MIN_Y) / (CLOUD_DECK_MAX_Y - CLOUD_DECK_MIN_Y);
      const rawCov = sampleWeatherCoverageCpu(weatherData, pos.x, pos.z, elapsed);
      const covLow = Math.max(0, rawCov - (1 - covParam * 2) * 0.85);
      const covHigh = clamp01(lerp(rawCov, rawCov * 0.42 + 0.72, (covParam - 0.5) * 2));
      const cov = covParam < 0.5 ? covLow : covHigh;
      if (cov > 0.22) {
        const vertProfile = Math.min(1, hFrac / 0.18) * Math.min(1, (1 - hFrac) / 0.28);
        const nVal = sampleNoise3DCpu(
          noiseData,
          (pos.x + elapsed * 6.5) * 0.00155,
          (pos.y + elapsed * 1.1) * 0.00155,
          (pos.z + elapsed * 2.4) * 0.00155,
        );
        const deckHit = clamp01((cov * 0.85 + nVal * 0.55 - 0.58) * 2.1 * vertProfile);
        if (deckHit > immersion) immersion = deckHit;
      }
    }

    // 2. Check visible lower fly-through cumulus cloud volumes
    for (let i = 0; i < lowerClouds.length; i++) {
      const c = lowerClouds[i];
      if (!c.mesh.visible) continue;
      const cx = c.mesh.position.x;
      const cy = c.mesh.position.y;
      const cz = c.mesh.position.z;

      const qx = (pos.x - cx) / c.halfSize.x;
      const qy = (pos.y - cy) / c.halfSize.y;
      const qz = (pos.z - cz) / c.halfSize.z;

      if (Math.abs(qx) < 0.92 && Math.abs(qy) < 0.92 && Math.abs(qz) < 0.92) {
        const dist = Math.hypot(qx * 1.05, qy * 1.15, qz * 1.05);
        if (dist < 0.92) {
          const env = clamp01((0.92 - dist) / 0.65);
          const nVal = sampleNoise3DCpu(
            noiseData,
            (pos.x - cx) * 0.0044 + c.seedOffset.x + elapsed * 0.010,
            (pos.y - cy) * 0.0044 + c.seedOffset.y + elapsed * 0.007,
            (pos.z - cz) * 0.0044 + c.seedOffset.z + elapsed * 0.005,
          );
          const volHit = clamp01((env * 0.85 + nVal * 0.5 - 0.36) * 1.75);
          if (volHit > immersion) immersion = volHit;
        }
      }
    }

    return immersion;
  };

  const dispose = () => {
    noise3D.dispose();
    weatherMap.dispose();
    deckGeo.dispose();
    deckMat.dispose();
    sharedBoxGeo.dispose();
    for (let i = 0; i < lowerClouds.length; i++) {
      lowerClouds[i].material.dispose();
    }
  };

  return {
    group,
    update,
    sampleCloudImmersion,
    dispose,
  };
}
