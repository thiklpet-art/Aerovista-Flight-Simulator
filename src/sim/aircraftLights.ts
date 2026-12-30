import * as THREE from 'three';

export interface AircraftLightsConfig {
  /** Port (left, red) wingtip position in aircraft root local coordinates */
  navLeft: [number, number, number];
  /** Starboard (right, green) wingtip position in aircraft root local coordinates */
  navRight: [number, number, number];
  /** Aft white navigation / tail strobe position */
  navTail: [number, number, number];
  /** Top dorsal / tail red anti-collision beacon */
  beaconTop: [number, number, number];
  /** Optional belly red anti-collision beacon */
  beaconBottom?: [number, number, number];
  /** Wingtip white strobe flasher positions (double-flash ICAO pattern) */
  strobes: Array<[number, number, number]>;
  /** Landing / taxi headlight origins (bright lens + volumetric beam cone) */
  landingLights: Array<[number, number, number]>;
  /** Origin for the real forward-projecting SpotLight */
  spotOrigin: [number, number, number];
  /** Target point in local aircraft space (forward -Z and slightly downward -Y) */
  spotTarget: [number, number, number];
  /** Beam length & spread scale */
  scale: number;
  /** Whether landing light is nose-gear mounted (dims when gear retracted) */
  landingTiedToGear?: boolean;
}

export interface AircraftLightsRig {
  group: THREE.Group;
  update: (
    elapsed: number,
    lightsOn: boolean,
    gearDeployed: boolean,
    nightFactor: number,
    crashed: boolean,
  ) => void;
  dispose: () => void;
}

/**
 * Generates a soft HDR-friendly radial glow texture for aircraft navigation, beacon, strobe & landing halos.
 */
function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(64, 64, 1, 64, 64, 62);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.18, 'rgba(255, 255, 255, 0.88)');
  grad.addColorStop(0.42, 'rgba(255, 255, 255, 0.34)');
  grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.08)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a vertical alpha gradient for realistic atmospheric volumetric landing-light cones.
 */
function createBeamConeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // ConeGeometry UVs have v=1 at apex (y = +h/2) and v=0 at wide base (y = -h/2)
  // Canvas y=0 corresponds to v=1 (top/apex), y=255 corresponds to v=0 (base)
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, 'rgba(255, 250, 232, 0.85)');
  grad.addColorStop(0.15, 'rgba(255, 248, 224, 0.42)');
  grad.addColorStop(0.55, 'rgba(226, 238, 255, 0.14)');
  grad.addColorStop(1.0, 'rgba(220, 235, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface BulbAndHalo {
  bulbMat: THREE.MeshBasicMaterial;
  sprite: THREE.Sprite;
  spriteMat: THREE.SpriteMaterial;
  baseScale: number;
  onColor: THREE.Color;
}

/**
 * Builds a complete, working ICAO aviation exterior lighting system attached to an aircraft root:
 * - Port Red / Starboard Green / Aft White Navigation Lights
 * - Flashing Red Anti-Collision Beacons (dorsal + optional ventral) with subtle fuselage bounce PointLight
 * - Crisp Double-Flash White Wingtip/Tail Strobes
 * - Real working THREE.SpotLight Landing/Taxi Light illuminating runway, terrain & buildings + volumetric cones
 */
export function createAircraftLightsRig(config: AircraftLightsConfig): AircraftLightsRig {
  const group = new THREE.Group();
  const s = config.scale;

  const glowTex = createGlowSpriteTexture();
  const beamTex = createBeamConeTexture();

  const bulbGeo = new THREE.SphereGeometry(0.105 * s, 10, 8);
  const headBulbGeo = new THREE.SphereGeometry(0.135 * s, 10, 8);

  const makeBulbAndHalo = (
    pos: [number, number, number],
    hex: number,
    spriteScale: number,
    isHeadlight = false,
  ): BulbAndHalo => {
    const onColor = new THREE.Color(hex);
    const bulbMat = new THREE.MeshBasicMaterial({
      color: onColor.clone().multiplyScalar(2.4), // HDR > 1.0 triggers selective Emissive Bloom
      toneMapped: false,
    });
    const bulb = new THREE.Mesh(isHeadlight ? headBulbGeo : bulbGeo, bulbMat);
    bulb.position.set(pos[0], pos[1], pos[2]);
    group.add(bulb);

    const spriteMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: onColor.clone().multiplyScalar(1.9),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.position.set(pos[0], pos[1], pos[2]);
    sprite.scale.setScalar(spriteScale * s);
    sprite.renderOrder = 6;
    group.add(sprite);

    return { bulbMat, sprite, spriteMat, baseScale: spriteScale * s, onColor };
  };

  // 1. Steady Navigation Position Lights (Red Port, Green Starboard, White Aft)
  const navNodes: BulbAndHalo[] = [
    makeBulbAndHalo(config.navLeft, 0xff2a24, 1.55),
    makeBulbAndHalo(config.navRight, 0x1ef268, 1.55),
    makeBulbAndHalo(config.navTail, 0xf8fafc, 1.35),
  ];

  // 2. Red Anti-Collision Rotating / Flashing Beacons
  const beaconNodes: BulbAndHalo[] = [makeBulbAndHalo(config.beaconTop, 0xff1e18, 2.35)];
  if (config.beaconBottom) {
    beaconNodes.push(makeBulbAndHalo(config.beaconBottom, 0xff1e18, 2.15));
  }

  // Subtle red fuselage bounce PointLight synchronized with anti-collision beacon
  const beaconBounceLight = new THREE.PointLight(0xff241c, 0, 26 * s, 1.6);
  beaconBounceLight.position.set(config.beaconTop[0], config.beaconTop[1] + 0.35 * s, config.beaconTop[2]);
  beaconBounceLight.castShadow = false;
  group.add(beaconBounceLight);

  // 3. High-Intensity Double-Flash White Strobes
  const strobeNodes: BulbAndHalo[] = config.strobes.map((pos) => makeBulbAndHalo(pos, 0xe8f6ff, 2.9));

  // 4. Landing / Taxi Headlights + Volumetric Atmospheric Cones + Real SpotLight
  const landingNodes: BulbAndHalo[] = config.landingLights.map((pos) =>
    makeBulbAndHalo(pos, 0xfff5d6, 2.25, true),
  );

  const coneLen = 46 * s;
  const coneRadius = 5.4 * s;
  const beamGeo = new THREE.ConeGeometry(coneRadius, coneLen, 16, 1, true);
  // Orient apex at origin (0,0,0) and project forward along -Z with gentle downward tilt
  beamGeo.translate(0, -coneLen * 0.5, 0);
  beamGeo.rotateX(-Math.PI / 2 + 0.085);

  const beamMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0xfff2cc,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  const beamMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < config.landingLights.length; i++) {
    const pos = config.landingLights[i];
    const cone = new THREE.Mesh(beamGeo, beamMat);
    cone.position.set(pos[0], pos[1], pos[2]);
    cone.renderOrder = 5;
    group.add(cone);
    beamMeshes.push(cone);
  }

  // Real forward-projecting SpotLight illuminating runway asphalt, hangars, trees, cows & terrain at night!
  const landingSpot = new THREE.SpotLight(0xfff4d4, 0, 290 * Math.sqrt(s), Math.PI * 0.23, 0.58, 1.05);
  landingSpot.position.set(config.spotOrigin[0], config.spotOrigin[1], config.spotOrigin[2]);
  landingSpot.castShadow = false;

  const spotTarget = new THREE.Object3D();
  spotTarget.position.set(config.spotTarget[0], config.spotTarget[1], config.spotTarget[2]);
  group.add(spotTarget);
  landingSpot.target = spotTarget;
  group.add(landingSpot);

  // Short-range wide taxi floodlight so the ground directly beneath/ahead of the nose wheels lights up warmly
  const taxiFlood = new THREE.SpotLight(0xffeec2, 0, 75 * Math.sqrt(s), Math.PI * 0.38, 0.72, 1.2);
  taxiFlood.position.set(config.spotOrigin[0], config.spotOrigin[1] + 0.25, config.spotOrigin[2] + 0.5);
  taxiFlood.castShadow = false;
  const taxiTarget = new THREE.Object3D();
  taxiTarget.position.set(config.spotTarget[0], config.spotTarget[1] * 2.2, config.spotTarget[2] * 0.28);
  group.add(taxiTarget);
  taxiFlood.target = taxiTarget;
  group.add(taxiFlood);

  const offBulbColor = new THREE.Color(0x1f2630);

  const update = (
    elapsed: number,
    lightsOn: boolean,
    gearDeployed: boolean,
    nightFactor: number,
    crashed: boolean,
  ) => {
    const active = lightsOn && !crashed;
    const nightBoost = 0.72 + nightFactor * 0.85; // brighter halos & bloom at night, crisp daylight visibility

    // 1. Steady Navigation Lights
    for (let i = 0; i < navNodes.length; i++) {
      const n = navNodes[i];
      if (active) {
        n.bulbMat.color.copy(n.onColor).multiplyScalar(1.9 + nightFactor * 1.3);
        n.sprite.visible = true;
        n.spriteMat.opacity = 0.55 + nightFactor * 0.42;
        n.sprite.scale.setScalar(n.baseScale * nightBoost);
      } else {
        n.bulbMat.color.copy(offBulbColor);
        n.sprite.visible = false;
      }
    }

    // 2. Red Anti-Collision Beacons (authentic ~1.05s ICAO red flash cycle)
    const beaconCycle = elapsed % 1.05;
    const beaconPulse =
      beaconCycle < 0.16 ? Math.sin((beaconCycle / 0.16) * Math.PI) : 0;
    const beaconEnv = active ? beaconPulse * beaconPulse : 0;

    for (let i = 0; i < beaconNodes.length; i++) {
      const b = beaconNodes[i];
      if (beaconEnv > 0.02) {
        b.bulbMat.color.copy(b.onColor).multiplyScalar(0.5 + beaconEnv * (2.6 + nightFactor * 1.6));
        b.sprite.visible = true;
        b.spriteMat.opacity = beaconEnv * (0.65 + nightFactor * 0.35);
        b.sprite.scale.setScalar(b.baseScale * (0.65 + beaconEnv * 0.75) * nightBoost);
      } else {
        b.bulbMat.color.copy(offBulbColor);
        b.sprite.visible = false;
      }
    }
    beaconBounceLight.intensity = beaconEnv * (3.5 + nightFactor * 18.0) * s;

    // 3. Double-Flash White Strobes (authentic Boeing/Airbus crisp twin strobe every 1.38s)
    const strobeCycle = (elapsed + 0.45) % 1.38;
    let strobeFlash = 0;
    if (strobeCycle < 0.065) {
      strobeFlash = Math.sin((strobeCycle / 0.065) * Math.PI);
    } else if (strobeCycle > 0.155 && strobeCycle < 0.22) {
      strobeFlash = Math.sin(((strobeCycle - 0.155) / 0.065) * Math.PI);
    }
    const strobeEnv = active ? strobeFlash : 0;

    for (let i = 0; i < strobeNodes.length; i++) {
      const st = strobeNodes[i];
      if (strobeEnv > 0.02) {
        st.bulbMat.color.copy(st.onColor).multiplyScalar(1.2 + strobeEnv * (3.4 + nightFactor * 2.0));
        st.sprite.visible = true;
        st.spriteMat.opacity = strobeEnv * (0.72 + nightFactor * 0.28);
        st.sprite.scale.setScalar(st.baseScale * (0.7 + strobeEnv * 0.85) * nightBoost);
      } else {
        st.bulbMat.color.copy(offBulbColor);
        st.sprite.visible = false;
      }
    }

    // 4. Landing / Taxi Lights + Real SpotLight + Volumetric Beam Cones
    const gearFactor = config.landingTiedToGear ? (gearDeployed ? 1.0 : 0.0) : 1.0;
    const landingActive = active && gearFactor > 0.05;

    for (let i = 0; i < landingNodes.length; i++) {
      const l = landingNodes[i];
      if (landingActive) {
        l.bulbMat.color.copy(l.onColor).multiplyScalar(2.4 + nightFactor * 1.8);
        l.sprite.visible = true;
        l.spriteMat.opacity = 0.62 + nightFactor * 0.36;
        l.sprite.scale.setScalar(l.baseScale * (0.85 + nightFactor * 0.72));
      } else {
        l.bulbMat.color.copy(offBulbColor);
        l.sprite.visible = false;
      }
    }

    // Volumetric light beam cones are subtly visible in daylight and dramatic at night
    beamMat.opacity = landingActive ? 0.045 + nightFactor * 0.26 : 0;
    for (let i = 0; i < beamMeshes.length; i++) {
      beamMeshes[i].visible = landingActive;
    }

    // Real SpotLight illumination on runway, hangars, terrain & wildlife
    if (landingActive) {
      landingSpot.intensity = (18 + nightFactor * 195) * Math.sqrt(s);
      taxiFlood.intensity = (8 + nightFactor * 68) * Math.sqrt(s);
    } else {
      landingSpot.intensity = 0;
      taxiFlood.intensity = 0;
    }
  };

  const dispose = () => {
    glowTex.dispose();
    beamTex.dispose();
    bulbGeo.dispose();
    headBulbGeo.dispose();
    beamGeo.dispose();
    beamMat.dispose();
    for (const node of [...navNodes, ...beaconNodes, ...strobeNodes, ...landingNodes]) {
      node.bulbMat.dispose();
      node.spriteMat.dispose();
    }
  };

  return { group, update, dispose };
}
