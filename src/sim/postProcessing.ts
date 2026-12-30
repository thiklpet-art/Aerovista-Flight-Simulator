import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/**
 * Velocity-driven radial + rotational aviation Motion Blur shader.
 * Preserves sharp center visibility for cockpit instruments and target acquisition
 * while smoothly streaking peripheral terrain, clouds, and runway edges at high airspeed,
 * rapid rolls/pitch maneuvers, and afterburner surge.
 */
const AviationMotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null },
    uRadialStrength: { value: 0.0 },
    uVelocityDir: { value: new THREE.Vector2(0, 0) },
    uRollSpin: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uRadialStrength;
    uniform vec2 uVelocityDir;
    uniform float uRollSpin;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - vec2(0.5);
      float dist = length(centered);

      // Keep center reticle / aircraft crisp; ramp blur gently toward screen periphery
      float edgeMask = smoothstep(0.14, 0.72, dist);

      // Radial speed-line vector + rotational bank smear + pitch/yaw whip vector
      vec2 radialVec = centered * (uRadialStrength * edgeMask);
      vec2 spinVec = vec2(-centered.y, centered.x) * (uRollSpin * edgeMask);
      vec2 totalBlur = radialVec + spinVec + uVelocityDir * (0.35 + 0.65 * edgeMask);

      // Cap maximum UV displacement to keep visuals clean and artifact-free
      float blurLen = length(totalBlur);
      if (blurLen < 0.00045) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }
      if (blurLen > 0.036) {
        totalBlur *= (0.036 / blurLen);
      }

      // 8-tap Gaussian-weighted directional shutter integration
      vec4 accum = vec4(0.0);
      float totalWeight = 0.0;
      for (int i = 0; i < 8; i++) {
        float t = (float(i) / 7.0) - 0.5;
        float w = 1.0 - abs(t) * 1.15;
        vec2 sampleUv = clamp(vUv + totalBlur * t, vec2(0.001), vec2(0.999));
        accum += texture2D(tDiffuse, sampleUv) * w;
        totalWeight += w;
      }
      gl_FragColor = accum / totalWeight;
    }
  `,
};

export interface PostProcessUpdateParams {
  dt: number;
  airspeedKnots: number;
  maxHudSpeedKt: number;
  pitchRate: number;
  rollRate: number;
  yawRate: number;
  afterburnerActive: boolean;
  nightFactor: number;
  crashed: boolean;
  started: boolean;
}

export interface FlightPostProcessor {
  render: () => void;
  update: (params: PostProcessUpdateParams) => void;
  setSize: (width: number, height: number) => void;
  dispose: () => void;
}

/**
 * HDR Emissive Bloom (UnrealBloomPass) + Dynamic Aviation Motion Blur post-processing pipeline.
 * Automatically bypasses multi-pass overhead on software WebGL (isSoftwareGl) per Three.js SKILL.md.
 */
export function createFlightPostProcessor(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  isSoftwareGl: boolean,
): FlightPostProcessor {
  if (isSoftwareGl) {
    return {
      render: () => renderer.render(scene, camera),
      update: () => {},
      setSize: () => {},
      dispose: () => {},
    };
  }

  const pixelRatio = renderer.getPixelRatio();
  const rtWidth = Math.max(1, Math.floor(width * pixelRatio));
  const rtHeight = Math.max(1, Math.floor(height * pixelRatio));

  // Half-float HDR render target with 4x WebGL2 MSAA so emissive lights > 1.0 bloom cleanly
  const renderTarget = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
    type: THREE.HalfFloatType,
    samples: 4,
  });

  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Selective HDR Emissive Bloom: crisp halo on aircraft strobes, nav lights, runway edge lights,
  // 737 cabin windows, F-16 afterburner, explosions & glowing sky rings without washing out clouds
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5))),
    0.34, // daylight bloom strength
    0.48, // bloom radius
    0.98, // luminance threshold (only true HDR emissive surfaces & specular glints bloom)
  );
  composer.addPass(bloomPass);

  // Velocity-driven Aviation Motion Blur pass
  const motionBlurPass = new ShaderPass(AviationMotionBlurShader);
  composer.addPass(motionBlurPass);

  // OutputPass applies ACESFilmic tone mapping and linear -> sRGB conversion cleanly
  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // Smoothed motion blur uniforms for zero-jitter shutter response
  let smoothRadial = 0;
  let smoothRoll = 0;
  let smoothVelX = 0;
  let smoothVelY = 0;

  const update = (p: PostProcessUpdateParams) => {
    const dt = Math.min(0.05, Math.max(0.001, p.dt));

    // Dynamic Emissive Bloom tuning: subtly stronger & warmer threshold at night so all aviation lights pop
    const targetStrength = THREE.MathUtils.lerp(0.32, 0.72, p.nightFactor) + (p.afterburnerActive ? 0.14 : 0);
    const targetThreshold = THREE.MathUtils.lerp(0.98, 0.74, p.nightFactor);
    const targetRadius = THREE.MathUtils.lerp(0.42, 0.62, p.nightFactor);

    bloomPass.strength = THREE.MathUtils.damp(bloomPass.strength, targetStrength, 5.0, dt);
    bloomPass.threshold = THREE.MathUtils.damp(bloomPass.threshold, targetThreshold, 5.0, dt);
    bloomPass.radius = THREE.MathUtils.damp(bloomPass.radius, targetRadius, 5.0, dt);

    // Dynamic Motion Blur calculation from airspeed + angular rates
    let targetRadial = 0;
    let targetRoll = 0;
    let targetVelX = 0;
    let targetVelY = 0;

    if (p.started && !p.crashed) {
      // Normalized airspeed above cruise threshold drives subtle peripheral speed-streaks
      const speedRatio = THREE.MathUtils.clamp((p.airspeedKnots - 65) / Math.max(80, p.maxHudSpeedKt - 65), 0, 1.35);
      targetRadial = speedRatio * speedRatio * 0.022 + (p.afterburnerActive ? 0.011 : 0);

      // Snap-rolls, hard turns & pitch pull-ups add cinematic rotational/directional shutter smear
      targetRoll = THREE.MathUtils.clamp(-p.rollRate * 0.012, -0.024, 0.024);
      targetVelX = THREE.MathUtils.clamp(-p.yawRate * 0.014, -0.016, 0.016);
      targetVelY = THREE.MathUtils.clamp(p.pitchRate * 0.015, -0.020, 0.020);
    }

    smoothRadial = THREE.MathUtils.damp(smoothRadial, targetRadial, 7.5, dt);
    smoothRoll = THREE.MathUtils.damp(smoothRoll, targetRoll, 9.0, dt);
    smoothVelX = THREE.MathUtils.damp(smoothVelX, targetVelX, 9.0, dt);
    smoothVelY = THREE.MathUtils.damp(smoothVelY, targetVelY, 9.0, dt);

    motionBlurPass.uniforms.uRadialStrength.value = smoothRadial;
    motionBlurPass.uniforms.uRollSpin.value = smoothRoll;
    (motionBlurPass.uniforms.uVelocityDir.value as THREE.Vector2).set(smoothVelX, smoothVelY);
  };

  const setSize = (w: number, h: number) => {
    const safeW = Math.max(1, w);
    const safeH = Math.max(1, h);
    composer.setSize(safeW, safeH);
    bloomPass.resolution.set(Math.max(1, Math.floor(safeW * 0.5)), Math.max(1, Math.floor(safeH * 0.5)));
  };

  const render = () => {
    composer.render();
  };

  const dispose = () => {
    bloomPass.dispose();
    motionBlurPass.dispose();
    outputPass.dispose();
    renderTarget.dispose();
    composer.dispose();
  };

  return { render, update, setSize, dispose };
}
