import * as THREE from 'three';
import { RUNWAY_END_PRESETS } from './terrain';
import type { RunwayEndId } from './types';

// Dynamic ICAO 4-Light Optical PAPI (Precision Approach Path Indicator) System
// Installed on the left side of the aiming point for ALL 4 runway ends (RWY 36, 18, 09, 27).
// Each lamp transitions optically between HDR White (above glideslope) and HDR Red (below glideslope)
// based on the aircraft's live geometric elevation angle to the touchdown aiming point:
//   - Unit 0 (innermost): 3.50 deg
//   - Unit 1:             3.17 deg
//   - Unit 2:             2.83 deg
//   - Unit 3 (outermost): 2.50 deg
// On a standard 3.00 deg glideslope, the pilot sees 2 White + 2 Red ("Two White, Two Red — You're Dead Ahead").

export interface PapiStatus {
  runwayId: RunwayEndId | null;
  whiteCount: number; // 0..4 (2 = on 3.0 deg glideslope)
  glideAngleDeg: number;
  label: string;
}

interface PapiLamp {
  thresholdDeg: number;
  bulbMat: THREE.MeshBasicMaterial;
  glowMat: THREE.SpriteMaterial;
  glowSprite: THREE.Sprite;
}

interface PapiUnit {
  runwayId: RunwayEndId;
  aimX: number;
  aimY: number;
  aimZ: number;
  dirX: number; // Runway landing direction (forward)
  dirZ: number;
  lamps: PapiLamp[];
}

export interface PapiLightSystem {
  group: THREE.Group;
  update: (aircraftPos: THREE.Vector3, nightFactor: number) => PapiStatus;
  dispose: () => void;
}

const WHITE_HDR_DAY = new THREE.Color(0xfffef5).multiplyScalar(2.6);
const WHITE_HDR_NIGHT = new THREE.Color(0xfffef5).multiplyScalar(3.4);
const RED_HDR_DAY = new THREE.Color(0xff2b2b).multiplyScalar(2.6);
const RED_HDR_NIGHT = new THREE.Color(0xff2424).multiplyScalar(3.5);
const _tmpWhite = new THREE.Color();
const _tmpRed = new THREE.Color();
const _tmpCol = new THREE.Color();

function createPapiGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.85)');
  grad.addColorStop(0.52, 'rgba(255, 255, 255, 0.28)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const PAPI_THRESHOLDS_DEG = [3.5, 3.17, 2.83, 2.5];

export function createPapiLightSystem(): PapiLightSystem {
  const group = new THREE.Group();
  const units: PapiUnit[] = [];

  const glowTex = createPapiGlowTexture();
  const housingMat = new THREE.MeshStandardMaterial({
    color: 0x1e2530,
    roughness: 0.72,
    metalness: 0.28,
  });
  const hoodMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.55,
    metalness: 0.15,
  });
  const boxGeo = new THREE.BoxGeometry(1.7, 0.72, 1.15);
  const hoodGeo = new THREE.BoxGeometry(1.78, 0.12, 1.24);
  const legGeo = new THREE.CylinderGeometry(0.09, 0.11, 0.55, 6);
  const lensGeo = new THREE.SphereGeometry(0.36, 10, 8);

  const runwayIds: RunwayEndId[] = ['rwy36', 'rwy18', 'rwy09', 'rwy27'];

  for (const rwyId of runwayIds) {
    const preset = RUNWAY_END_PRESETS[rwyId];
    // Aiming point is 55m past the runway threshold along the landing direction
    const aimX = preset.thresholdX + preset.dirX * 55;
    const aimZ = preset.thresholdZ + preset.dirZ * 55;
    const aimY = preset.surfaceY;

    // Left vector relative to landing direction (dirX, 0, dirZ): left = (dirZ, 0, -dirX)
    const leftX = preset.dirZ;
    const leftZ = -preset.dirX;

    const unitGroup = new THREE.Group();
    const lamps: PapiLamp[] = [];

    for (let i = 0; i < 4; i++) {
      // Positioned cleanly beside the runway edge (22m to 34m left of centerline)
      const lateralDist = 22.5 + i * 3.8;
      const lx = aimX + leftX * lateralDist;
      const lz = aimZ + leftZ * lateralDist;

      const boxRoot = new THREE.Group();
      boxRoot.position.set(lx, aimY, lz);
      // Face toward approaching aircraft (-dir)
      boxRoot.rotation.y = Math.atan2(-preset.dirX, -preset.dirZ);

      const box = new THREE.Mesh(boxGeo, housingMat);
      box.position.y = 0.58;
      boxRoot.add(box);

      const hood = new THREE.Mesh(hoodGeo, hoodMat);
      hood.position.y = 0.96;
      boxRoot.add(hood);

      for (const sx of [-0.55, 0.55]) {
        const leg = new THREE.Mesh(legGeo, housingMat);
        leg.position.set(sx, 0.25, 0);
        boxRoot.add(leg);
      }

      const bulbMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(i < 2 ? 0xffffff : 0xff2b2b).multiplyScalar(2.6),
        toneMapped: false,
      });
      const lens = new THREE.Mesh(lensGeo, bulbMat);
      lens.position.set(0, 0.6, 0.56);
      boxRoot.add(lens);

      const glowMat = new THREE.SpriteMaterial({
        map: glowTex,
        color: i < 2 ? 0xfffef5 : 0xff3b3b,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const glowSprite = new THREE.Sprite(glowMat);
      glowSprite.position.set(0, 0.62, 0.72);
      glowSprite.scale.set(3.4, 3.4, 1);
      boxRoot.add(glowSprite);

      unitGroup.add(boxRoot);
      lamps.push({
        thresholdDeg: PAPI_THRESHOLDS_DEG[i],
        bulbMat,
        glowMat,
        glowSprite,
      });
    }

    group.add(unitGroup);
    units.push({
      runwayId: rwyId,
      aimX,
      aimY,
      aimZ,
      dirX: preset.dirX,
      dirZ: preset.dirZ,
      lamps,
    });
  }

  const update = (aircraftPos: THREE.Vector3, nightFactor: number): PapiStatus => {
    _tmpWhite.copy(WHITE_HDR_DAY).lerp(WHITE_HDR_NIGHT, nightFactor);
    _tmpRed.copy(RED_HDR_DAY).lerp(RED_HDR_NIGHT, nightFactor);

    let bestStatus: PapiStatus = {
      runwayId: null,
      whiteCount: 2,
      glideAngleDeg: 3.0,
      label: '2W 2R',
    };
    let bestApproachScore = Infinity;

    for (let u = 0; u < units.length; u++) {
      const unit = units[u];
      // Vector from aiming point back toward approaching aircraft
      const dx = aircraftPos.x - unit.aimX;
      const dz = aircraftPos.z - unit.aimZ;

      // Positive distAhead means aircraft is in front of the aiming point on approach
      const distAhead = -(dx * unit.dirX + dz * unit.dirZ);
      const crossTrack = Math.abs(dx * unit.dirZ - dz * unit.dirX);
      const heightAbove = Math.max(0, aircraftPos.y - (unit.aimY + 0.6));

      const onApproachSide = distAhead > 15 && distAhead < 3800;
      const angleDeg = onApproachSide
        ? THREE.MathUtils.radToDeg(Math.atan2(heightAbove, Math.max(10, distAhead)))
        : 3.0;

      // Scale glow sprites slightly larger at long approach range so PAPI is crisp from 2 NM out
      const distScale = THREE.MathUtils.clamp(2.8 + distAhead * 0.0085, 2.8, 12.5);
      const visibilityBoost = onApproachSide
        ? THREE.MathUtils.lerp(0.68, 1.0, nightFactor)
        : 0.25 + nightFactor * 0.35;

      let whiteCount = 0;
      for (let i = 0; i < 4; i++) {
        const lamp = unit.lamps[i];
        // Smooth optical transition band (±0.08 deg) like real split red/white Fresnel optics
        const t = THREE.MathUtils.clamp((angleDeg - (lamp.thresholdDeg - 0.08)) / 0.16, 0, 1);
        if (angleDeg >= lamp.thresholdDeg) whiteCount++;

        _tmpCol.copy(_tmpRed).lerp(_tmpWhite, t);
        lamp.bulbMat.color.copy(_tmpCol);
        lamp.glowMat.color.copy(_tmpCol);
        lamp.glowMat.opacity = visibilityBoost;
        lamp.glowSprite.scale.set(distScale, distScale, 1);
      }

      // Track the most relevant runway approach for HUD PAPI telemetry
      if (onApproachSide && crossTrack < 520) {
        const score = distAhead + crossTrack * 1.8;
        if (score < bestApproachScore) {
          bestApproachScore = score;
          let label = '2W 2R · ON GLIDE';
          if (whiteCount === 4) label = '4W · TOO HIGH';
          else if (whiteCount === 3) label = '3W 1R · HIGH';
          else if (whiteCount === 1) label = '1W 3R · LOW';
          else if (whiteCount === 0) label = '4R · TOO LOW';
          bestStatus = {
            runwayId: unit.runwayId,
            whiteCount,
            glideAngleDeg: angleDeg,
            label,
          };
        }
      }
    }

    return bestStatus;
  };

  const dispose = () => {
    glowTex.dispose();
    housingMat.dispose();
    hoodMat.dispose();
    boxGeo.dispose();
    hoodGeo.dispose();
    legGeo.dispose();
    lensGeo.dispose();
    for (const unit of units) {
      for (const lamp of unit.lamps) {
        lamp.bulbMat.dispose();
        lamp.glowMat.dispose();
      }
    }
  };

  return { group, update, dispose };
}
