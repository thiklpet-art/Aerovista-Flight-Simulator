import * as THREE from 'three';

export interface AtmosphericSkyHandles {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  moonDirection: THREE.Vector3;
  update: (
    cameraPos: THREE.Vector3,
    elapsed: number,
    nightFactor: number,
    fogColor?: THREE.Color,
    overcast?: number,
    lightningFlash?: number,
  ) => void;
  dispose: () => void;
}

/**
 * Physically based Rayleigh + Mie + Ozone single-scattering atmospheric sky dome.
 * Supports smooth Day -> Night transition with limb-darkened sun, silver full moon + lunar corona,
 * and multi-magnitude procedural twinkling starfield.
 */
export function createAtmosphericSky(
  sunDirection: THREE.Vector3,
  horizonFogHex: number,
  isSoftwareGl: boolean,
): AtmosphericSkyHandles {
  const skyGeo = new THREE.SphereGeometry(3250, 44, 28);
  const viewSamples = isSoftwareGl ? 6 : 12;
  const lightSamples = isSoftwareGl ? 3 : 6;
  const moonDirection = new THREE.Vector3(-0.55, 0.44, 0.70).normalize();

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDirection.clone().normalize() },
      uMoonDir: { value: moonDirection.clone() },
      uFogColor: { value: new THREE.Color(horizonFogHex) },
      uCameraAltitude: { value: 0.0 },
      uSunIntensity: { value: 21.5 },
      uNightFactor: { value: 0.0 },
      uOvercast: { value: 0.0 },
      uLightningFlash: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      out vec3 vRayDir;
      void main() {
        vRayDir = normalize(position);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform vec3 uSunDir;
      uniform vec3 uMoonDir;
      uniform vec3 uFogColor;
      uniform float uCameraAltitude;
      uniform float uSunIntensity;
      uniform float uNightFactor;
      uniform float uOvercast;
      uniform float uLightningFlash;
      uniform float uTime;

      in vec3 vRayDir;
      out vec4 fragColor;

      const float PI = 3.14159265359;
      const float R_EARTH = 6371000.0;
      const float R_ATMO = 6471000.0;
      const float H_RAYLEIGH = 8000.0;
      const float H_MIE = 1200.0;

      // Physical sea-level scattering & ozone absorption coefficients (m^-1)
      const vec3 BETA_R = vec3(5.8e-6, 13.5e-6, 33.1e-6);
      const vec3 BETA_M = vec3(18.0e-6);
      const vec3 BETA_OZONE = vec3(0.65e-6, 1.881e-6, 0.085e-6);

      const int VIEW_SAMPLES = ${viewSamples};
      const int LIGHT_SAMPLES = ${lightSamples};

      vec2 raySphereIntersect(vec3 ro, vec3 rd, float rad) {
        float b = dot(ro, rd);
        float c = dot(ro, ro) - rad * rad;
        float d = b * b - c;
        if (d < 0.0) return vec2(1e9, -1e9);
        float sd = sqrt(d);
        return vec2(-b - sd, -b + sd);
      }

      float rayleighPhase(float mu) {
        return 3.0 / (16.0 * PI) * (1.0 + mu * mu);
      }

      float miePhase(float mu, float g) {
        float g2 = g * g;
        float denom = max(0.0001, 1.0 + g2 - 2.0 * g * mu);
        return 3.0 / (8.0 * PI) * ((1.0 - g2) * (1.0 + mu * mu)) / ((2.0 + g2) * pow(denom, 1.5));
      }

      // Ozone layer peaks around 25km altitude
      float ozoneDensity(float h) {
        return max(0.0, 1.0 - abs(h - 25000.0) / 15000.0);
      }

      vec3 computeOpticalDepthToSun(vec3 pos, vec3 sunDir) {
        vec2 hit = raySphereIntersect(pos, sunDir, R_ATMO);
        if (hit.y <= 0.0) return vec3(100.0);
        float stepLen = hit.y / float(LIGHT_SAMPLES);
        float odR = 0.0;
        float odM = 0.0;
        float odO = 0.0;
        for (int i = 0; i < LIGHT_SAMPLES; i++) {
          vec3 p = pos + sunDir * ((float(i) + 0.5) * stepLen);
          float h = max(0.0, length(p) - R_EARTH);
          odR += exp(-h / H_RAYLEIGH) * stepLen;
          odM += exp(-h / H_MIE) * stepLen;
          odO += ozoneDensity(h) * stepLen;
        }
        return BETA_R * odR + BETA_M * 1.11 * odM + BETA_OZONE * odO;
      }

      float hash31(vec3 p) {
        p = fract(p * vec3(443.8975, 397.2973, 491.1871));
        p += dot(p, p.yzx + 19.19);
        return fract((p.x + p.y) * p.z);
      }

      vec3 sampleStarfield(vec3 rd, float time) {
        vec3 stars = vec3(0.0);
        // Two angular scales: crisp bright primary stars + fine dense alpine dust stars
        for (int layer = 0; layer < 2; layer++) {
          float scale = layer == 0 ? 185.0 : 340.0;
          vec3 p = rd * scale;
          vec3 cell = floor(p);
          vec3 f = fract(p) - 0.5;
          float rnd = hash31(cell + float(layer) * 71.0);
          float threshold = layer == 0 ? 0.991 : 0.986;
          if (rnd > threshold) {
            vec3 jitter = vec3(
              hash31(cell + 13.1) - 0.5,
              hash31(cell + 29.7) - 0.5,
              hash31(cell + 53.3) - 0.5
            ) * 0.55;
            float dist = length(f - jitter);
            float brightness = (rnd - threshold) / (1.0 - threshold);
            float core = smoothstep(layer == 0 ? 0.22 : 0.17, 0.015, dist);
            float twinkle = 0.72 + 0.28 * sin(time * (1.8 + rnd * 4.5) + rnd * 62.83);
            // Realistic spectral star tints (warm K-type amber -> crisp white -> blue O/B giants)
            float temp = hash31(cell + 97.4);
            vec3 starTint = mix(vec3(1.0, 0.82, 0.64), vec3(0.76, 0.88, 1.0), temp);
            float mag = layer == 0 ? (1.1 + brightness * 2.2) : (0.45 + brightness * 0.95);
            stars += starTint * core * mag * twinkle;
          }
        }
        return stars;
      }

      vec3 acesFilmic(vec3 x) {
        return (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
      }

      void main() {
        vec3 rd = normalize(vRayDir);
        vec3 sunDir = normalize(uSunDir);
        vec3 moonDir = normalize(uMoonDir);
        float night = clamp(uNightFactor, 0.0, 1.0);
        float dayWeight = 1.0 - night * 0.965;

        // Exaggerate altitude slightly so climbing visibly deepens upper-stratosphere azure
        float obsHeight = 140.0 + max(0.0, uCameraAltitude) * 4.5;
        vec3 ro = vec3(0.0, R_EARTH + obsHeight, 0.0);

        vec3 sampleDir = normalize(vec3(rd.x, max(rd.y, 0.008), rd.z));
        vec2 atmoHit = raySphereIntersect(ro, sampleDir, R_ATMO);
        float rayLen = max(0.0, atmoHit.y);

        float stepLen = rayLen / float(VIEW_SAMPLES);
        vec3 totalR = vec3(0.0);
        vec3 totalM = vec3(0.0);
        float odR = 0.0;
        float odM = 0.0;
        float odO = 0.0;

        for (int i = 0; i < VIEW_SAMPLES; i++) {
          vec3 p = ro + sampleDir * ((float(i) + 0.5) * stepLen);
          float h = max(0.0, length(p) - R_EARTH);

          float dR = exp(-h / H_RAYLEIGH) * stepLen;
          float dM = exp(-h / H_MIE) * stepLen;
          float dO = ozoneDensity(h) * stepLen;

          odR += dR;
          odM += dM;
          odO += dO;

          vec3 tauView = BETA_R * odR + BETA_M * 1.11 * odM + BETA_OZONE * odO;
          vec3 tauSun = computeOpticalDepthToSun(p, sunDir);
          vec3 transmittance = exp(-(tauView + tauSun));

          totalR += dR * transmittance;
          totalM += dM * transmittance;
        }

        float mu = dot(rd, sunDir);
        float phaseR = rayleighPhase(mu);
        float phaseM = miePhase(mu, 0.78);

        vec3 dayRadiance = uSunIntensity * (totalR * BETA_R * phaseR + totalM * BETA_M * phaseM);
        dayRadiance += vec3(0.032, 0.068, 0.135) * (1.0 - exp(-odR * 4.0e-5));

        float overcast = clamp(uOvercast, 0.0, 1.0);
        float clearSunMask = 1.0 - smoothstep(0.18, 0.88, overcast);

        // Limb-darkened physical solar disc + warm Mie corona (fades out at night or thick overcast)
        if (rd.y > -0.02 && dayWeight > 0.04 && clearSunMask > 0.01) {
          float sunAngle = acos(clamp(mu, -1.0, 1.0));
          float sunRadius = 0.0115;
          float discMask = smoothstep(sunRadius, sunRadius * 0.42, sunAngle);
          float limb = pow(clamp(1.0 - sunAngle / sunRadius, 0.0, 1.0), 0.35);
          vec3 sunTrans = exp(-computeOpticalDepthToSun(ro, sunDir));
          float horizonFade = smoothstep(-0.02, 0.06, rd.y);
          dayRadiance += sunTrans * vec3(1.0, 0.94, 0.84) * (discMask * limb * 18.0 + pow(max(mu, 0.0), 96.0) * 1.25) * horizonFade * (1.0 - smoothstep(0.05, 0.65, night)) * clearSunMask;
        }

        // Shift daytime sky toward cool alpine storm slate under rain/overcast
        vec3 stormDaySky = mix(vec3(0.32, 0.38, 0.46), vec3(0.16, 0.21, 0.28), smoothstep(0.0, 0.72, max(rd.y, 0.0)));
        dayRadiance = mix(dayRadiance, stormDaySky, overcast * 0.72);

        // Moonlit alpine night sky gradient + silver full moon + twinkling starfield
        vec3 nightRadiance = vec3(0.0);
        if (night > 0.005) {
          float h = clamp(rd.y, 0.0, 1.0);
          vec3 nightHorizon = vec3(0.024, 0.048, 0.098);
          vec3 nightMid = vec3(0.010, 0.024, 0.058);
          vec3 nightZenith = vec3(0.003, 0.008, 0.024);
          nightRadiance = mix(nightHorizon, nightMid, smoothstep(0.0, 0.25, h));
          nightRadiance = mix(nightRadiance, nightZenith, smoothstep(0.20, 0.82, h));

          // Lunar atmospheric Mie scatter halo & crisp silver moon disc with subtle maria shading
          float muMoon = dot(rd, moonDir);
          float moonGlow = pow(max(muMoon, 0.0), 10.0) * 0.065 + pow(max(muMoon, 0.0), 90.0) * 0.32;
          nightRadiance += vec3(0.55, 0.72, 1.0) * moonGlow * smoothstep(-0.05, 0.12, rd.y) * (0.22 + 0.78 * clearSunMask);

          if (rd.y > -0.02 && clearSunMask > 0.05) {
            float moonAngle = acos(clamp(muMoon, -1.0, 1.0));
            float moonRad = 0.0165;
            if (moonAngle < moonRad * 1.2) {
              float moonDisc = smoothstep(moonRad, moonRad * 0.82, moonAngle);
              float maria = 0.84 + 0.16 * sin(rd.x * 190.0 + rd.z * 140.0) * cos(rd.y * 210.0 - rd.x * 110.0);
              nightRadiance += vec3(2.8, 3.1, 3.6) * moonDisc * maria * smoothstep(-0.02, 0.05, rd.y) * clearSunMask;
            }
          }

          // Twinkling stars above horizon haze (veiled under dense clouds/rain)
          float starHorizon = smoothstep(0.02, 0.22, rd.y);
          float moonSuppress = 1.0 - smoothstep(0.02, 0.10, max(0.0, muMoon - 0.92));
          if (starHorizon > 0.01 && clearSunMask > 0.02) {
            nightRadiance += sampleStarfield(rd, uTime) * starHorizon * moonSuppress * clearSunMask;
          }
        }

        vec3 skyRadiance = dayRadiance * dayWeight + nightRadiance * smoothstep(0.0, 0.85, night);

        // Brief atmospheric sheet-lightning illumination during severe thunderstorms
        if (uLightningFlash > 0.005) {
          skyRadiance += vec3(0.46, 0.58, 0.86) * uLightningFlash * (0.35 + 0.65 * smoothstep(-0.04, 0.52, rd.y));
        }

        // Seamless horizon aerial-perspective blend matching live scene FogExp2
        float horizonBand = exp(-abs(rd.y) * mix(11.0, 6.5, overcast));
        vec3 linearFog = uFogColor;
        skyRadiance = mix(skyRadiance, linearFog * mix(1.12, 1.0, night), horizonBand * mix(0.74, 0.90, overcast));

        // Below-horizon soft alpine ground-atmosphere bounce
        if (rd.y < 0.0) {
          vec3 groundHaze = linearFog * mix(vec3(0.68, 0.74, 0.80), vec3(0.32, 0.38, 0.50), night);
          skyRadiance = mix(skyRadiance, groundHaze, smoothstep(0.0, -0.32, rd.y));
        }

        // Output linear-ish HDR so EffectComposer UnrealBloomPass can softly bloom sun/moon/stars
        vec3 mapped = acesFilmic(skyRadiance * 1.08);
        vec3 srgb = pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2));
        fragColor = vec4(srgb, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(skyGeo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;

  const update = (
    cameraPos: THREE.Vector3,
    elapsed: number,
    nightFactor: number,
    fogColor?: THREE.Color,
    overcast = 0,
    lightningFlash = 0,
  ) => {
    mesh.position.copy(cameraPos);
    material.uniforms.uCameraAltitude.value = Math.max(0, cameraPos.y);
    material.uniforms.uTime.value = elapsed;
    material.uniforms.uNightFactor.value = nightFactor;
    material.uniforms.uOvercast.value = overcast;
    material.uniforms.uLightningFlash.value = lightningFlash;
    if (fogColor) {
      (material.uniforms.uFogColor.value as THREE.Color).copy(fogColor);
    }
  };

  const dispose = () => {
    skyGeo.dispose();
    material.dispose();
  };

  return { mesh, material, moonDirection, update, dispose };
}
