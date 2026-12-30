import * as THREE from 'three';
import { createAircraftLightsRig } from './aircraftLights';
import { createAircraftPbrTextures } from './pbrTextures';
import type { AircraftType } from './types';

export const AIRCRAFT_GEAR_HEIGHT = 1.32;

export interface AircraftSpec {
  type: AircraftType;
  name: string;
  shortName: string;
  subtitle: string;
  hasRetractableGear: boolean;
  gearHeight: number;
  bellyClearance: number;
  gearDrag: number;
  hasWeapons: boolean;
  maxRockets: number;
  maxAmmo: number;
  rocketHardpoints: Array<[number, number, number]>;
  cannonMuzzle: [number, number, number];
  mass: number;
  wingArea: number;
  maxThrust: number;
  cl0: number;
  clSlope: number;
  flapLift: number;
  cd0: number;
  inducedDragK: number;
  flapsDrag: number;
  thrustSpeedFalloff: number;
  thrustSpeedFloor: number;
  maxPitchRate: number;
  maxRollRate: number;
  maxYawRate: number;
  rotRespAir: number;
  rotRespGround: number;
  engineSpoolRate: number;
  brakeDecel: number;
  rotateSpeedKnots: number;
  rotatePitchStartMs: number;
  cruiseSpeedMs: number;
  cruiseThrottle: number;
  approachSpeedMs: number;
  approachThrottle: number;
  flybySpeedMs: number;
  flybyThrottle: number;
  stallWarnCleanKt: number;
  stallWarnFlapsKt: number;
  hudMaxSpeedKt: number;
  chaseOffset: [number, number, number];
  chaseLookAhead: number;
  cockpitEye: [number, number, number];
  cockpitLookAhead: number;
  orbitRadius: number;
  orbitHeight: number;
  collisionProbes: Array<{ name: string; offset: THREE.Vector3 }>;
}

export const AIRCRAFT_SPECS: Record<AircraftType, AircraftSpec> = {
  prop: {
    type: 'prop',
    name: 'SkyTourer Prop',
    shortName: 'Prop',
    subtitle: 'Single-Engine Touring',
    hasRetractableGear: false,
    gearHeight: 1.32,
    bellyClearance: 0.85,
    gearDrag: 0,
    hasWeapons: false,
    maxRockets: 0,
    maxAmmo: 0,
    rocketHardpoints: [],
    cannonMuzzle: [0, 0, -3.2],
    mass: 1050,
    wingArea: 16.2,
    maxThrust: 4250,
    cl0: 0.36,
    clSlope: 4.95,
    flapLift: 0.36,
    cd0: 0.031,
    inducedDragK: 0.054,
    flapsDrag: 0.036,
    thrustSpeedFalloff: 0.0072,
    thrustSpeedFloor: 0.32,
    maxPitchRate: 1.15,
    maxRollRate: 1.75,
    maxYawRate: 0.72,
    rotRespAir: 5.2,
    rotRespGround: 7.5,
    engineSpoolRate: 4.5,
    brakeDecel: 11.5,
    rotateSpeedKnots: 42,
    rotatePitchStartMs: 9,
    cruiseSpeedMs: 50,
    cruiseThrottle: 0.66,
    approachSpeedMs: 33.5,
    approachThrottle: 0.34,
    flybySpeedMs: 54,
    flybyThrottle: 0.8,
    stallWarnCleanKt: 38,
    stallWarnFlapsKt: 34,
    hudMaxSpeedKt: 145,
    chaseOffset: [0, 3.85, 13.8],
    chaseLookAhead: 14,
    cockpitEye: [0, 0.78, -0.58],
    cockpitLookAhead: 28,
    orbitRadius: 16.5,
    orbitHeight: 4.4,
    collisionProbes: [
      { name: 'Nose', offset: new THREE.Vector3(0, 0.04, -3.2) },
      { name: 'Left Wingtip', offset: new THREE.Vector3(-5.5, 0.55, -0.4) },
      { name: 'Right Wingtip', offset: new THREE.Vector3(5.5, 0.55, -0.4) },
      { name: 'Tail Fin', offset: new THREE.Vector3(0, 1.75, 4.4) },
    ],
  },
  jet737: {
    type: 'jet737',
    name: 'AeroJet 737',
    shortName: '737 Jet',
    subtitle: 'Twin-Turbofan Airliner',
    hasRetractableGear: true,
    gearHeight: 2.18,
    bellyClearance: 1.25,
    gearDrag: 0.018,
    hasWeapons: false,
    maxRockets: 0,
    maxAmmo: 0,
    rocketHardpoints: [],
    cannonMuzzle: [0, 0, -10.0],
    mass: 18500,
    wingArea: 108,
    maxThrust: 96000,
    cl0: 0.34,
    clSlope: 4.65,
    flapLift: 0.62,
    cd0: 0.027,
    inducedDragK: 0.048,
    flapsDrag: 0.048,
    thrustSpeedFalloff: 0.0026,
    thrustSpeedFloor: 0.58,
    maxPitchRate: 0.82,
    maxRollRate: 1.08,
    maxYawRate: 0.48,
    rotRespAir: 3.8,
    rotRespGround: 6.2,
    engineSpoolRate: 2.3,
    brakeDecel: 14.5,
    rotateSpeedKnots: 72,
    rotatePitchStartMs: 22,
    cruiseSpeedMs: 76, // ~148 kt scenic valley cruise
    cruiseThrottle: 0.58,
    approachSpeedMs: 49, // ~95 kt stable airliner final approach
    approachThrottle: 0.32,
    flybySpeedMs: 88, // ~171 kt jetliner low pass
    flybyThrottle: 0.78,
    stallWarnCleanKt: 64,
    stallWarnFlapsKt: 54,
    hudMaxSpeedKt: 240,
    chaseOffset: [0, 6.2, 24.5],
    chaseLookAhead: 20,
    cockpitEye: [0, 1.15, -7.85],
    cockpitLookAhead: 40,
    orbitRadius: 27,
    orbitHeight: 6.4,
    collisionProbes: [
      { name: 'Nose Radome', offset: new THREE.Vector3(0, 0.15, -10.3) },
      { name: 'Left Wingtip', offset: new THREE.Vector3(-10.4, 0.9, 2.2) },
      { name: 'Right Wingtip', offset: new THREE.Vector3(10.4, 0.9, 2.2) },
      { name: 'Tail Fin', offset: new THREE.Vector3(0, 4.9, 10.2) },
    ],
  },
  f16: {
    type: 'f16',
    name: 'Viper F-16',
    shortName: 'F-16',
    subtitle: 'Fighter Jet · Rockets & 20mm',
    hasRetractableGear: true,
    gearHeight: 1.56,
    bellyClearance: 0.88,
    gearDrag: 0.022,
    hasWeapons: true,
    maxRockets: 6,
    maxAmmo: 500,
    // Ordered firing sequence: inner pylons -> outer pylons -> wingtip Sidewinder rails
    rocketHardpoints: [
      [-2.15, -0.34, 0.25],
      [2.15, -0.34, 0.25],
      [-3.35, -0.32, 0.78],
      [3.35, -0.32, 0.78],
      [-4.92, -0.02, 1.48],
      [4.92, -0.02, 1.48],
    ],
    cannonMuzzle: [-0.88, 0.26, -2.95],
    mass: 8500,
    wingArea: 28,
    maxThrust: 88000,
    cl0: 0.24,
    clSlope: 4.55,
    flapLift: 0.48,
    cd0: 0.021,
    inducedDragK: 0.044,
    flapsDrag: 0.038,
    thrustSpeedFalloff: 0.0014,
    thrustSpeedFloor: 0.65,
    maxPitchRate: 1.75,
    maxRollRate: 3.05,
    maxYawRate: 0.88,
    rotRespAir: 7.0,
    rotRespGround: 7.4,
    engineSpoolRate: 3.8,
    brakeDecel: 18.5,
    rotateSpeedKnots: 85,
    rotatePitchStartMs: 26,
    cruiseSpeedMs: 118, // ~230 kt agile fighter cruise
    cruiseThrottle: 0.56,
    approachSpeedMs: 60, // ~117 kt fighter final approach
    approachThrottle: 0.3,
    flybySpeedMs: 162, // ~315 kt high-speed fighter pass
    flybyThrottle: 0.84,
    stallWarnCleanKt: 72,
    stallWarnFlapsKt: 60,
    hudMaxSpeedKt: 460,
    chaseOffset: [0, 3.6, 15.2],
    chaseLookAhead: 24,
    cockpitEye: [0, 0.9, -2.55],
    cockpitLookAhead: 48,
    orbitRadius: 17.5,
    orbitHeight: 4.1,
    collisionProbes: [
      { name: 'Nose Radome', offset: new THREE.Vector3(0, 0.04, -7.8) },
      { name: 'Left Wingtip Rail', offset: new THREE.Vector3(-4.95, 0.0, 1.55) },
      { name: 'Right Wingtip Rail', offset: new THREE.Vector3(4.95, 0.0, 1.55) },
      { name: 'Vertical Tail', offset: new THREE.Vector3(0, 3.45, 5.2) },
    ],
  },
};

export interface AircraftModel {
  type: AircraftType;
  root: THREE.Group;
  contactShadow: THREE.Mesh;
  contactShadowMat: THREE.MeshBasicMaterial;
  setCockpitViewMode: (isCockpit: boolean) => void;
  setCrashedVisual: (crashed: boolean) => void;
  snapLandingGear: (deployed: boolean) => void;
  setLoadedRockets: (remaining: number) => void;
  setMuzzleFlash: (active: boolean) => void;
  updateVisuals: (
    dt: number,
    engineRpm: number,
    pitchInput: number,
    rollInput: number,
    yawInput: number,
    flapsDeployed: boolean,
    crashed?: boolean,
    gearDeployed?: boolean,
    lightsOn?: boolean,
    nightFactor?: number,
    elapsed?: number,
  ) => void;
  dispose: () => void;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(10, 15, 24, 0.55)');
  grad.addColorStop(0.55, 'rgba(10, 15, 24, 0.24)');
  grad.addColorStop(1, 'rgba(10, 15, 24, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function create737FuselageTexture(): THREE.CanvasTexture {
  // Cylinder UV wraps circumferentially along U (0..1) and lengthwise along V (0..1)
  // After rotateX(PI/2), V=1 is nose (-Z), V=0 is tail (+Z), U=0.25 is right (+X), U=0.75 is left (-X)
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Glossy airliner white upper fuselage
  ctx.fillStyle = '#f6f8fc';
  ctx.fillRect(0, 0, 512, 512);

  // Metallic grey-blue lower belly (around U = 0.0 / 1.0 bottom)
  const drawBelly = (uStart: number, uWidth: number) => {
    ctx.fillStyle = '#cfd8e3';
    ctx.fillRect(uStart, 0, uWidth, 512);
  };
  drawBelly(0, 82);
  drawBelly(430, 82);

  // Deep cobalt & gold airline cheatline stripes along left (U~0.75 -> x=384) and right (U~0.25 -> x=128) flanks
  const drawFlank = (centerU: number, dir: number) => {
    const cx = centerU * 512;
    // Cobalt stripe below windows
    ctx.fillStyle = '#0c4a8a';
    ctx.fillRect(cx - dir * 32 - 14, 0, 26, 512);
    // Warm gold pinstripe above cobalt
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(cx - dir * 14 - 4, 0, 7, 512);

    // Row of 24 crisp passenger cabin windows
    ctx.fillStyle = '#152538';
    for (let i = 0; i < 24; i++) {
      const y = 34 + i * 18.8;
      // Skip emergency overwing exit door gap
      if (i === 11) continue;
      ctx.beginPath();
      ctx.roundRect(cx + dir * 2 - 5, y, 11, 8.5, 4);
      ctx.fill();

      // Subtle sky reflection glint inside each window
      ctx.fillStyle = 'rgba(147, 197, 253, 0.35)';
      ctx.fillRect(cx + dir * 2 - 3, y + 1.5, 4, 3);
      ctx.fillStyle = '#152538';
    }

    // Forward & aft cabin passenger doors
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.65)';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - dir * 8 - 10, 462, 22, 26);
    ctx.strokeRect(cx - dir * 8 - 10, 12, 22, 22);
  };

  drawFlank(0.25, 1);
  drawFlank(0.75, -1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Companion emissive mask for the Boeing 737 fuselage cylinder so all 24 passenger cabin windows
 * on both flanks glow warm golden light at night (and trigger selective Emissive Bloom).
 */
function create737CabinEmissiveTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 512, 512);

  const drawLitFlank = (centerU: number, dir: number) => {
    const cx = centerU * 512;
    for (let i = 0; i < 24; i++) {
      if (i === 11) continue;
      const y = 34 + i * 18.8;
      // Subtle realistic window shade variation (a couple shades drawn dim, most glowing warmly)
      const shade = i === 4 || i === 16 ? '#5a4420' : i % 5 === 0 ? '#ffd784' : '#ffebad';
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.roundRect(cx + dir * 2 - 5, y, 11, 8.5, 4);
      ctx.fill();
    }
  };

  drawLitFlank(0.25, 1);
  drawLitFlank(0.75, -1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createPropAircraftModel(isSoftwareGl: boolean): AircraftModel {
  const root = new THREE.Group();
  const pbr = createAircraftPbrTextures(isSoftwareGl ? 1 : 4);
  const panelNormScale = new THREE.Vector2(0.42, 0.42);

  const fuselageWhite = new THREE.MeshStandardMaterial({
    color: 0xf4f7fb,
    roughness: 0.92,
    metalness: 0.22,
    normalMap: pbr.normalMap,
    normalScale: panelNormScale,
    roughnessMap: pbr.roughnessMap,
  });
  const liveryCrimson = new THREE.MeshStandardMaterial({
    color: 0xc8282b,
    roughness: 0.85,
    metalness: 0.28,
    normalMap: pbr.normalMap,
    normalScale: panelNormScale,
    roughnessMap: pbr.roughnessMap,
  });
  const liveryNavy = new THREE.MeshStandardMaterial({
    color: 0x162b49,
    roughness: 0.88,
    metalness: 0.34,
    normalMap: pbr.normalMap,
    normalScale: panelNormScale,
    roughnessMap: pbr.roughnessMap,
  });
  const metalChrome = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.48,
    metalness: 0.92,
    roughnessMap: pbr.roughnessMap,
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x262d38,
    roughness: 0.52,
    metalness: 0.65,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x181b20,
    roughness: 0.92,
    metalness: 0.02,
  });
  const cockpitInteriorMat = new THREE.MeshStandardMaterial({
    color: 0x1c2330,
    roughness: 0.82,
    metalness: 0.15,
  });
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x1c3554,
    roughness: 0.08,
    metalness: 0.15,
    clearcoat: 1.0,
    transparent: true,
    opacity: isSoftwareGl ? 0.55 : 0.48,
    depthWrite: false,
  });

  // 1. Sculpted Fuselage (nose at -Z, tail at +Z)
  const forwardFuselage = new THREE.Mesh(new THREE.BoxGeometry(1.16, 1.08, 3.0), fuselageWhite);
  forwardFuselage.position.set(0, 0.06, -0.35);
  forwardFuselage.castShadow = true;
  forwardFuselage.receiveShadow = true;
  root.add(forwardFuselage);

  const cowlGeo = new THREE.CylinderGeometry(0.42, 0.62, 1.45, 12);
  cowlGeo.rotateX(Math.PI / 2);
  const noseCowl = new THREE.Mesh(cowlGeo, liveryNavy);
  noseCowl.scale.set(0.96, 0.88, 1);
  noseCowl.position.set(0, 0.04, -2.5);
  noseCowl.castShadow = true;
  root.add(noseCowl);

  const tailBoomGeo = new THREE.CylinderGeometry(0.2, 0.58, 3.6, 10);
  tailBoomGeo.rotateX(Math.PI / 2);
  const tailBoom = new THREE.Mesh(tailBoomGeo, fuselageWhite);
  tailBoom.scale.set(0.92, 0.94, 1);
  tailBoom.position.set(0, 0.14, 2.85);
  tailBoom.castShadow = true;
  root.add(tailBoom);

  for (const side of [-1, 1]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 4.4), liveryCrimson);
    stripe.position.set(side * 0.58, 0.02, 0.45);
    root.add(stripe);
  }

  // Cockpit glare shield & windshield frame
  const dashboard = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.28, 0.72), cockpitInteriorMat);
  dashboard.position.set(0, 0.48, -1.22);
  root.add(dashboard);

  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.68, 0.06), darkMetal);
    strut.position.set(side * 0.49, 0.82, -1.02);
    strut.rotation.x = 0.52;
    strut.rotation.z = side * 0.12;
    root.add(strut);
  }
  const topArch = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 0.08), darkMetal);
  topArch.position.set(0, 1.12, -0.78);
  root.add(topArch);

  const canopyGeo = new THREE.SphereGeometry(0.68, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const canopyGlass = new THREE.Mesh(canopyGeo, canopyMat);
  canopyGlass.scale.set(0.84, 0.82, 2.15);
  canopyGlass.position.set(0, 0.55, -0.15);
  canopyGlass.renderOrder = 3;
  root.add(canopyGlass);

  // 2. Main Wings
  const wingSpanHalf = 5.3;
  for (const side of [-1, 1]) {
    const wingPanel = new THREE.Group();
    wingPanel.position.set(side * 0.52, 0.36, -0.45);
    wingPanel.rotation.z = side * 0.045;

    const mainWing = new THREE.Mesh(new THREE.BoxGeometry(wingSpanHalf, 0.16, 1.48), fuselageWhite);
    mainWing.position.set(side * (wingSpanHalf * 0.5), 0, 0);
    mainWing.castShadow = true;
    mainWing.receiveShadow = true;
    wingPanel.add(mainWing);

    const wingStripe = new THREE.Mesh(new THREE.BoxGeometry(wingSpanHalf * 0.94, 0.17, 0.24), liveryCrimson);
    wingStripe.position.set(side * (wingSpanHalf * 0.49), 0.005, -0.58);
    wingPanel.add(wingStripe);

    const wingTip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 1.25), liveryNavy);
    wingTip.position.set(side * (wingSpanHalf + 0.1), 0.06, 0.05);
    wingTip.rotation.z = side * 0.25;
    wingPanel.add(wingTip);

    const wingStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.35, 6), metalChrome);
    wingStrut.position.set(side * 1.15, -0.35, -0.08);
    wingStrut.rotation.z = side * 1.22;
    wingPanel.add(wingStrut);

    root.add(wingPanel);
  }

  // Animated Flaps & Ailerons
  const flapGeo = new THREE.BoxGeometry(1.9, 0.07, 0.36);
  flapGeo.translate(0, 0, 0.18);
  const leftFlap = new THREE.Mesh(flapGeo, liveryNavy);
  leftFlap.position.set(-1.75, 0.42, 0.28);
  root.add(leftFlap);

  const rightFlap = new THREE.Mesh(flapGeo, liveryNavy);
  rightFlap.position.set(1.75, 0.42, 0.28);
  root.add(rightFlap);

  const aileronGeo = new THREE.BoxGeometry(2.15, 0.07, 0.32);
  aileronGeo.translate(0, 0, 0.16);
  const leftAileron = new THREE.Mesh(aileronGeo, liveryCrimson);
  leftAileron.position.set(-4.1, 0.52, 0.28);
  root.add(leftAileron);

  const rightAileron = new THREE.Mesh(aileronGeo, liveryCrimson);
  rightAileron.position.set(4.1, 0.52, 0.28);
  root.add(rightAileron);

  // 3. Empennage
  const hStab = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.11, 0.85), fuselageWhite);
  hStab.position.set(0, 0.32, 4.35);
  hStab.castShadow = true;
  root.add(hStab);

  const elevGeo = new THREE.BoxGeometry(3.2, 0.08, 0.36);
  elevGeo.translate(0, 0, 0.18);
  const elevator = new THREE.Mesh(elevGeo, liveryCrimson);
  elevator.position.set(0, 0.32, 4.78);
  root.add(elevator);

  const vStabShape = new THREE.Shape();
  vStabShape.moveTo(0, 0);
  vStabShape.lineTo(1.25, 0);
  vStabShape.lineTo(0.82, 1.55);
  vStabShape.lineTo(0.28, 1.55);
  vStabShape.closePath();

  const vStabGeo = new THREE.ExtrudeGeometry(vStabShape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  vStabGeo.rotateY(-Math.PI / 2);
  vStabGeo.translate(0.06, 0.3, 3.65);
  const vStab = new THREE.Mesh(vStabGeo, liveryNavy);
  vStab.castShadow = true;
  root.add(vStab);

  const rudderGeo = new THREE.BoxGeometry(0.09, 1.48, 0.42);
  rudderGeo.translate(0, 0, 0.21);
  const rudder = new THREE.Mesh(rudderGeo, liveryCrimson);
  rudder.position.set(0, 1.06, 4.74);
  root.add(rudder);

  // Full Working Aviation Lights Rig for SkyTourer Prop (Nav, Top Red Beacon, Wingtip Strobes, Landing Light + SpotLight)
  const lightsRig = createAircraftLightsRig({
    navLeft: [-5.96, 0.72, -0.77],
    navRight: [5.96, 0.72, -0.77],
    navTail: [0, 0.34, 4.86],
    beaconTop: [0, 1.92, 4.55],
    strobes: [
      [-5.96, 0.74, -0.58],
      [5.96, 0.74, -0.58],
    ],
    landingLights: [[-1.65, 0.44, -1.2], [1.65, 0.44, -1.2]],
    spotOrigin: [0, 0.15, -3.15],
    spotTarget: [0, -14, -135],
    scale: 0.92,
  });
  root.add(lightsRig.group);

  // 4. Tricycle Landing Gear
  const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.18, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.2, 10);
  hubGeo.rotateZ(Math.PI / 2);

  const noseStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.82, 8), metalChrome);
  noseStrut.position.set(0, -0.68, -2.05);
  noseStrut.rotation.x = 0.18;
  root.add(noseStrut);

  const noseWheel = new THREE.Mesh(wheelGeo, rubberMat);
  noseWheel.scale.setScalar(0.84);
  noseWheel.position.set(0, -1.08, -2.14);
  noseWheel.castShadow = true;
  root.add(noseWheel);

  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.95, 0.18), metalChrome);
    leg.position.set(side * 0.92, -0.68, -0.05);
    leg.rotation.z = side * 0.44;
    root.add(leg);

    const mainWheel = new THREE.Mesh(wheelGeo, rubberMat);
    mainWheel.position.set(side * 1.24, -1.04, -0.05);
    mainWheel.castShadow = true;
    root.add(mainWheel);

    const hub = new THREE.Mesh(hubGeo, metalChrome);
    hub.position.set(side * 1.24, -1.04, -0.05);
    root.add(hub);

    const fairing = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), fuselageWhite);
    fairing.scale.set(0.65, 0.72, 1.85);
    fairing.position.set(side * 1.24, -0.95, -0.02);
    root.add(fairing);
  }

  // 5. Spinning Propeller Assembly
  const propellerGroup = new THREE.Group();
  propellerGroup.position.set(0, 0.04, -3.26);

  const spinnerGeo = new THREE.ConeGeometry(0.24, 0.56, 12);
  spinnerGeo.rotateX(-Math.PI / 2);
  const spinner = new THREE.Mesh(spinnerGeo, metalChrome);
  spinner.position.z = -0.22;
  propellerGroup.add(spinner);

  const bladeGeo = new THREE.BoxGeometry(0.18, 1.98, 0.045);
  const blade1 = new THREE.Mesh(bladeGeo, darkMetal);
  blade1.rotation.y = 0.22;
  propellerGroup.add(blade1);

  for (const end of [-1, 1]) {
    const tip = new THREE.Mesh(
      new THREE.BoxGeometry(0.19, 0.16, 0.05),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
    );
    tip.position.set(0, end * 0.92, 0);
    tip.rotation.y = 0.22;
    propellerGroup.add(tip);
  }

  const propDiscMat = new THREE.MeshBasicMaterial({
    color: 0xdbeafe,
    transparent: true,
    opacity: 0.12,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const propDisc = new THREE.Mesh(new THREE.CircleGeometry(1.0, 20), propDiscMat);
  propDisc.position.z = -0.04;
  propellerGroup.add(propDisc);

  root.add(propellerGroup);

  const shadowTex = createContactShadowTexture();
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 9.5), contactShadowMat);
  contactShadow.rotation.x = -Math.PI / 2;

  let currentFlapAngle = 0;

  const setCockpitViewMode = (isCockpit: boolean) => {
    canopyGlass.visible = !isCockpit;
  };

  const setCrashedVisual = (crashed: boolean) => {
    if (crashed) {
      liveryNavy.color.setHex(0x1f242c);
      fuselageWhite.color.setHex(0xb8bec7);
      propellerGroup.rotation.x = 0.28;
      propDiscMat.opacity = 0;
    } else {
      liveryNavy.color.setHex(0x162b49);
      fuselageWhite.color.setHex(0xf4f7fb);
      propellerGroup.rotation.x = 0;
    }
  };

  const updateVisuals = (
    dt: number,
    engineRpm: number,
    pitchInput: number,
    rollInput: number,
    yawInput: number,
    flapsDeployed: boolean,
    crashed = false,
    gearDeployed = true,
    lightsOn = true,
    nightFactor = 0,
    elapsed = 0,
  ) => {
    lightsRig.update(elapsed, lightsOn, gearDeployed, nightFactor, crashed);
    if (crashed) {
      propDiscMat.opacity = 0;
      return;
    }
    const radPerSec = 10 + engineRpm * 62;
    propellerGroup.rotation.z -= radPerSec * dt;
    propDiscMat.opacity = 0.06 + engineRpm * 0.24;

    const targetFlap = flapsDeployed ? 0.42 : 0;
    currentFlapAngle += (targetFlap - currentFlapAngle) * Math.min(1, dt * 6);
    leftFlap.rotation.x = -currentFlapAngle;
    rightFlap.rotation.x = -currentFlapAngle;

    const maxAileron = 0.38;
    leftAileron.rotation.x = -rollInput * maxAileron;
    rightAileron.rotation.x = rollInput * maxAileron;

    elevator.rotation.x = pitchInput * 0.36;
    rudder.rotation.y = -yawInput * 0.38;
  };

  const dispose = () => {
    lightsRig.dispose();
    pbr.dispose();
    shadowTex.dispose();
    contactShadow.geometry.dispose();
    contactShadowMat.dispose();
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  };

  return {
    type: 'prop',
    root,
    contactShadow,
    contactShadowMat,
    setCockpitViewMode,
    setCrashedVisual,
    snapLandingGear: () => {},
    setLoadedRockets: () => {},
    setMuzzleFlash: () => {},
    updateVisuals,
    dispose,
  };
}

function createBoeing737Model(isSoftwareGl: boolean): AircraftModel {
  const root = new THREE.Group();
  const pbr = createAircraftPbrTextures(isSoftwareGl ? 1 : 4);
  const panelNormScale = new THREE.Vector2(0.45, 0.45);

  const fuselageTex = create737FuselageTexture();
  const cabinEmissiveTex = create737CabinEmissiveTexture();
  const cabinTubeMat = new THREE.MeshStandardMaterial({
    map: fuselageTex,
    emissive: new THREE.Color(0xffd98a),
    emissiveMap: cabinEmissiveTex,
    emissiveIntensity: 0.0,
    roughness: 0.82,
    metalness: 0.22,
    normalMap: pbr.normalMap,
    normalScale: panelNormScale,
    roughnessMap: pbr.roughnessMap,
  });
  const airlinerWhite = new THREE.MeshStandardMaterial({
    color: 0xf6f8fc,
    roughness: 0.82,
    metalness: 0.2,
    normalMap: pbr.normalMap,
    normalScale: panelNormScale,
    roughnessMap: pbr.roughnessMap,
  });
  const wingGrey = new THREE.MeshStandardMaterial({
    color: 0xdbe3ee,
    roughness: 0.94,
    metalness: 0.34,
    normalMap: pbr.normalMap,
    normalScale: panelNormScale,
    roughnessMap: pbr.roughnessMap,
  });
  const cobaltLivery = new THREE.MeshStandardMaterial({
    color: 0x0c4a8a,
    roughness: 0.84,
    metalness: 0.32,
    normalMap: pbr.normalMap,
    normalScale: panelNormScale,
    roughnessMap: pbr.roughnessMap,
  });
  const goldAccent = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.84,
    metalness: 0.38,
    roughnessMap: pbr.roughnessMap,
  });
  const metalChrome = new THREE.MeshStandardMaterial({
    color: 0xd8e0ea,
    roughness: 0.45,
    metalness: 0.92,
    roughnessMap: pbr.roughnessMap,
  });
  const titaniumDark = new THREE.MeshStandardMaterial({
    color: 0x2a323e,
    roughness: 0.92,
    metalness: 0.8,
    normalMap: pbr.normalMap,
    normalScale: panelNormScale,
    roughnessMap: pbr.roughnessMap,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x16191e,
    roughness: 0.92,
    metalness: 0.02,
  });
  const cockpitGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0d1f36,
    emissive: new THREE.Color(0xfbbf24),
    emissiveIntensity: 0.0,
    roughness: 0.06,
    metalness: 0.25,
    clearcoat: 1.0,
    transparent: true,
    opacity: isSoftwareGl ? 0.85 : 0.78,
  });
  const exhaustGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff7b29).multiplyScalar(1.6),
    transparent: true,
    opacity: 0.12,
    toneMapped: false,
  });

  // 1. Pressurized Narrow-Body Fuselage (21.5m nose-to-tail, nose at -Z)
  const mainTubeGeo = new THREE.CylinderGeometry(1.36, 1.36, 13.4, 24, 1, false);
  mainTubeGeo.rotateX(Math.PI / 2);
  const mainTube = new THREE.Mesh(mainTubeGeo, cabinTubeMat);
  mainTube.position.set(0, 0.36, -0.35);
  mainTube.castShadow = true;
  mainTube.receiveShadow = true;
  root.add(mainTube);

  // Wing-to-body aerodynamic belly fairing
  const bellyFairing = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.72, 5.4), wingGrey);
  bellyFairing.position.set(0, -0.68, -0.15);
  bellyFairing.castShadow = true;
  root.add(bellyFairing);

  // Iconic Boeing 737 Tapered Nose Section & Radome
  const noseUpperGeo = new THREE.CylinderGeometry(0.76, 1.36, 2.4, 22);
  noseUpperGeo.rotateX(Math.PI / 2);
  const noseUpper = new THREE.Mesh(noseUpperGeo, airlinerWhite);
  noseUpper.position.set(0, 0.24, -8.2);
  noseUpper.castShadow = true;
  root.add(noseUpper);

  const noseTipGeo = new THREE.SphereGeometry(0.76, 18, 14);
  const noseTip = new THREE.Mesh(noseTipGeo, airlinerWhite);
  noseTip.scale.set(1.0, 0.92, 1.75);
  noseTip.position.set(0, 0.14, -9.38);
  noseTip.castShadow = true;
  root.add(noseTip);

  // Sculpted 737 Wrap-Around Cockpit Windshield Band (hidden in cockpit view)
  const windshieldGroup = new THREE.Group();
  const centerWindshield = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.56, 0.75), cockpitGlassMat);
  centerWindshield.position.set(0, 0.88, -8.35);
  centerWindshield.rotation.x = 0.44;
  windshieldGroup.add(centerWindshield);

  for (const side of [-1, 1]) {
    const sidePane = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.48, 0.82), cockpitGlassMat);
    sidePane.position.set(side * 0.86, 0.82, -7.85);
    sidePane.rotation.y = side * 0.55;
    sidePane.rotation.x = 0.18;
    windshieldGroup.add(sidePane);
  }
  root.add(windshieldGroup);

  // Flight-deck glare shield & window pillars (visible in Cockpit View!)
  const glareShield = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.26, 0.85), titaniumDark);
  glareShield.position.set(0, 0.72, -8.55);
  root.add(glareShield);
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.62, 0.08), titaniumDark);
    pillar.position.set(side * 0.68, 1.15, -8.45);
    pillar.rotation.x = 0.48;
    pillar.rotation.z = side * 0.14;
    root.add(pillar);
  }
  const centerPost = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.58, 0.07), titaniumDark);
  centerPost.position.set(0, 1.16, -8.58);
  centerPost.rotation.x = 0.48;
  root.add(centerPost);

  // Upswept Airliner Tail Cone + APU Exhaust Nozzle
  const tailConeGeo = new THREE.CylinderGeometry(0.32, 1.36, 4.9, 20);
  tailConeGeo.rotateX(Math.PI / 2);
  const tailCone = new THREE.Mesh(tailConeGeo, airlinerWhite);
  tailCone.position.set(0, 0.58, 8.75);
  tailCone.rotation.x = 0.075;
  tailCone.castShadow = true;
  root.add(tailCone);

  const apuGeo = new THREE.CylinderGeometry(0.18, 0.28, 0.65, 12);
  apuGeo.rotateX(Math.PI / 2);
  const apuNozzle = new THREE.Mesh(apuGeo, titaniumDark);
  apuNozzle.position.set(0, 0.74, 11.35);
  root.add(apuNozzle);

  // 2. Swept Low-Mounted Airliner Wings (~24° sweep) + Signature Blended Winglets
  const leftFlapGroup = new THREE.Group();
  const rightFlapGroup = new THREE.Group();
  const leftAileronGroup = new THREE.Group();
  const rightAileronGroup = new THREE.Group();

  for (const side of [-1, 1]) {
    const wingShape = new THREE.Shape();
    // Shape in X (span outward) and Y (chord backward -> mapped to +Z after rotateX(PI/2))
    wingShape.moveTo(0, -2.35); // root leading edge
    wingShape.lineTo(9.1, 1.35); // tip leading edge (swept back!)
    wingShape.lineTo(9.1, 2.55); // tip trailing edge
    wingShape.lineTo(0, 1.85); // root trailing edge
    wingShape.closePath();

    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.26,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    wingGeo.rotateX(Math.PI / 2);
    if (side < 0) {
      wingGeo.scale(-1, 1, 1);
    }

    const wingGroup = new THREE.Group();
    wingGroup.position.set(side * 1.18, -0.45, -0.35);
    wingGroup.rotation.z = side * 0.065; // authentic 737 positive wing dihedral

    const wingMesh = new THREE.Mesh(wingGeo, wingGrey);
    wingMesh.castShadow = true;
    wingMesh.receiveShadow = true;
    wingGroup.add(wingMesh);

    // Chrome leading-edge anti-ice slat strip
    const slatGeo = new THREE.BoxGeometry(9.6, 0.14, 0.24);
    const slat = new THREE.Mesh(slatGeo, metalChrome);
    slat.position.set(side * 4.55, -0.1, -0.5);
    slat.rotation.y = -side * 0.385;
    wingGroup.add(slat);

    // Signature 737 Blended Winglet rising cleanly at wingtip
    const wingletShape = new THREE.Shape();
    wingletShape.moveTo(0, 0);
    wingletShape.lineTo(1.22, 0);
    wingletShape.lineTo(1.62, 1.55);
    wingletShape.lineTo(1.12, 1.55);
    wingletShape.closePath();
    const wingletGeo = new THREE.ExtrudeGeometry(wingletShape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 1,
    });
    wingletGeo.rotateY(-Math.PI / 2);
    const winglet = new THREE.Mesh(wingletGeo, cobaltLivery);
    winglet.position.set(side * 9.08, -0.18, 1.32);
    winglet.rotation.z = -side * 0.2;
    winglet.castShadow = true;
    wingGroup.add(winglet);

    // Gold winglet accent bar
    const wingletTrim = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.56), goldAccent);
    wingletTrim.position.set(side * 9.26, 0.72, 2.15);
    wingletTrim.rotation.z = -side * 0.2;
    wingGroup.add(wingletTrim);

    // Underwing flap-track canoes (classic airliner detail!)
    for (const trackX of [2.5, 4.9, 6.9]) {
      const canoe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 1.45), airlinerWhite);
      canoe.position.set(side * trackX, -0.34, 1.65 + trackX * 0.09);
      wingGroup.add(canoe);
    }

    // Animated trailing-edge Flaps & Ailerons attached to wingGroup
    const flapGeo = new THREE.BoxGeometry(4.4, 0.1, 0.62);
    flapGeo.translate(0, 0, 0.31);
    const flapMesh = new THREE.Mesh(flapGeo, wingGrey);
    const fHolder = side < 0 ? leftFlapGroup : rightFlapGroup;
    fHolder.position.set(side * 3.1, -0.14, 1.92);
    fHolder.rotation.y = -side * 0.08;
    fHolder.add(flapMesh);
    wingGroup.add(fHolder);

    const aileronGeo = new THREE.BoxGeometry(2.55, 0.09, 0.44);
    aileronGeo.translate(0, 0, 0.22);
    const aileronMesh = new THREE.Mesh(aileronGeo, cobaltLivery);
    const aHolder = side < 0 ? leftAileronGroup : rightAileronGroup;
    aHolder.position.set(side * 7.45, -0.13, 2.32);
    aHolder.rotation.y = -side * 0.08;
    aHolder.add(aileronMesh);
    wingGroup.add(aHolder);

    root.add(wingGroup);
  }

  // 3. Twin Underwing High-Bypass Turbofan Jet Engines (CFM56 / LEAP style)
  const fanRotors: THREE.Group[] = [];
  const enginePods: THREE.Group[] = [];

  for (const side of [-1, 1]) {
    const pod = new THREE.Group();
    pod.position.set(side * 3.55, -0.82, -1.35);

    // Aerodynamic forward-swept pylon attaching nacelle to wing
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.85, 2.35), wingGrey);
    pylon.position.set(0, 0.62, 0.62);
    pod.add(pylon);

    // Outer Turbofan Nacelle Cowling (subtle 737 flattened-bottom profile via scale)
    const nacelleGeo = new THREE.CylinderGeometry(0.76, 0.72, 2.95, 20);
    nacelleGeo.rotateX(Math.PI / 2);
    const nacelle = new THREE.Mesh(nacelleGeo, airlinerWhite);
    nacelle.scale.set(1.04, 0.94, 1.0);
    nacelle.castShadow = true;
    pod.add(nacelle);

    // Cobalt engine band stripe
    const engBandGeo = new THREE.CylinderGeometry(0.77, 0.765, 0.55, 20);
    engBandGeo.rotateX(Math.PI / 2);
    const engBand = new THREE.Mesh(engBandGeo, cobaltLivery);
    engBand.scale.set(1.04, 0.94, 1.0);
    engBand.position.z = 0.55;
    pod.add(engBand);

    // Polished chrome intake lip ring
    const lipGeo = new THREE.TorusGeometry(0.71, 0.075, 10, 24);
    const lip = new THREE.Mesh(lipGeo, metalChrome);
    lip.scale.set(1.04, 0.94, 1.0);
    lip.position.z = -1.46;
    pod.add(lip);

    // Dark intake throat
    const throat = new THREE.Mesh(new THREE.CircleGeometry(0.68, 20), titaniumDark);
    throat.position.z = -1.35;
    throat.rotation.y = Math.PI; // faces -Z? Wait: CircleGeometry faces +Z; rotateY(PI) faces -Z!
    pod.add(throat);

    // Spinning Turbofan Rotor Blades + Spinner Cone
    const fanGroup = new THREE.Group();
    fanGroup.position.z = -1.32;
    const fanSpinnerGeo = new THREE.ConeGeometry(0.2, 0.42, 12);
    fanSpinnerGeo.rotateX(-Math.PI / 2);
    const fanSpinner = new THREE.Mesh(fanSpinnerGeo, titaniumDark);
    fanSpinner.position.z = -0.14;
    fanGroup.add(fanSpinner);

    const fanBladeGeo = new THREE.BoxGeometry(0.11, 1.24, 0.04);
    for (let b = 0; b < 6; b++) {
      const blade = new THREE.Mesh(fanBladeGeo, metalChrome);
      blade.rotation.z = (b * Math.PI) / 6;
      fanGroup.add(blade);
    }
    pod.add(fanGroup);
    fanRotors.push(fanGroup);

    // Rear metallic hot-core exhaust cone + subtle heat glow
    const exhaustConeGeo = new THREE.CylinderGeometry(0.32, 0.54, 1.05, 16);
    exhaustConeGeo.rotateX(Math.PI / 2);
    const exhaustCone = new THREE.Mesh(exhaustConeGeo, titaniumDark);
    exhaustCone.position.z = 1.85;
    pod.add(exhaustCone);

    const glowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.36, 14), exhaustGlowMat);
    glowDisc.position.z = 2.38;
    pod.add(glowDisc);

    root.add(pod);
    enginePods.push(pod);
  }

  // 4. Swept Empennage (Iconic 737 Vertical Tail with Forward Dorsal Fillet + Horizontal Stabilizers)
  const vTailShape = new THREE.Shape();
  vTailShape.moveTo(0, 0); // dorsal fin front
  vTailShape.lineTo(1.85, 0.55); // dorsal fillet break
  vTailShape.lineTo(4.05, 4.15); // top leading edge
  vTailShape.lineTo(5.35, 4.15); // top trailing edge
  vTailShape.lineTo(4.55, 0); // root trailing edge
  vTailShape.closePath();

  const vTailGeo = new THREE.ExtrudeGeometry(vTailShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  vTailGeo.rotateY(-Math.PI / 2);
  vTailGeo.translate(0.12, 1.18, 5.45);
  const vTail = new THREE.Mesh(vTailGeo, cobaltLivery);
  vTail.castShadow = true;
  root.add(vTail);

  // Swept Gold Tail Livery Accent Ribbon
  const tailStripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 2.35), goldAccent);
  tailStripe.position.set(0, 3.15, 9.15);
  tailStripe.rotation.x = 0.62;
  root.add(tailStripe);

  // Animated Rudder
  const rudderGeo = new THREE.BoxGeometry(0.16, 3.65, 0.85);
  rudderGeo.translate(0, 0, 0.42);
  const rudder = new THREE.Mesh(rudderGeo, cobaltLivery);
  rudder.position.set(0, 3.25, 10.05);
  rudder.rotation.x = -0.18;
  root.add(rudder);

  // Swept Horizontal Stabilizers + Animated Elevators
  const leftElevGroup = new THREE.Group();
  const rightElevGroup = new THREE.Group();

  for (const side of [-1, 1]) {
    const hShape = new THREE.Shape();
    hShape.moveTo(0, -1.25);
    hShape.lineTo(3.85, 0.72);
    hShape.lineTo(3.85, 1.48);
    hShape.lineTo(0, 1.05);
    hShape.closePath();

    const hGeo = new THREE.ExtrudeGeometry(hShape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 1,
    });
    hGeo.rotateX(Math.PI / 2);
    if (side < 0) hGeo.scale(-1, 1, 1);

    const hGroup = new THREE.Group();
    hGroup.position.set(side * 0.45, 1.02, 8.85);
    hGroup.rotation.z = side * 0.07;

    const hMesh = new THREE.Mesh(hGeo, wingGrey);
    hMesh.castShadow = true;
    hGroup.add(hMesh);

    const elevGeo = new THREE.BoxGeometry(3.2, 0.08, 0.48);
    elevGeo.translate(0, 0, 0.24);
    const elevMesh = new THREE.Mesh(elevGeo, wingGrey);
    const eHolder = side < 0 ? leftElevGroup : rightElevGroup;
    eHolder.position.set(side * 1.9, -0.07, 1.24);
    eHolder.rotation.y = -side * 0.11;
    eHolder.add(elevMesh);
    hGroup.add(eHolder);

    root.add(hGroup);
  }

  // Full Working Boeing 737 Aviation Lights Rig (Wingtip Nav + Double-Flash Strobes, Dorsal & Ventral Red Beacons,
  // Aft Tail White Strobe/Position, Twin Wing-Root Landing Lights + Real Forward SpotLight)
  const lightsRig = createAircraftLightsRig({
    navLeft: [-10.35, 0.14, 1.02],
    navRight: [10.35, 0.14, 1.02],
    navTail: [0, 0.85, 11.45],
    beaconTop: [0, 1.78, -1.65],
    beaconBottom: [0, -1.06, -0.65],
    strobes: [
      [-10.42, 0.18, 1.55],
      [10.42, 0.18, 1.55],
      [0, 5.42, 10.22],
    ],
    landingLights: [
      [-2.15, -0.52, -2.55],
      [2.15, -0.52, -2.55],
    ],
    spotOrigin: [0, -0.62, -9.2],
    spotTarget: [0, -18, -185],
    scale: 1.45,
  });
  root.add(lightsRig.group);

  // 5. Retractable Airliner Tricycle Landing Gear (bottom of tires at y = -2.18 when deployed)
  const mainTireGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.26, 14);
  mainTireGeo.rotateZ(Math.PI / 2);
  const noseTireGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.2, 12);
  noseTireGeo.rotateZ(Math.PI / 2);

  // Nose gear pivot at fuselage belly — swings forward/up cleanly into nose wheel well
  const noseGearPivot = new THREE.Group();
  noseGearPivot.position.set(0, -0.58, -7.45);

  const noseStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 1.35, 10), metalChrome);
  noseStrut.position.set(0, -0.67, 0);
  noseGearPivot.add(noseStrut);

  for (const offset of [-0.17, 0.17]) {
    const tire = new THREE.Mesh(noseTireGeo, rubberMat);
    tire.position.set(offset, -1.26, 0);
    tire.castShadow = true;
    noseGearPivot.add(tire);
  }
  const noseLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xfffbeb }),
  );
  noseLight.position.set(0, -0.77, -0.17);
  noseGearPivot.add(noseLight);
  root.add(noseGearPivot);

  // Nose gear bay doors (hinged left & right)
  const noseDoors: Array<{ pivot: THREE.Group; side: number }> = [];
  for (const side of [-1, 1]) {
    const doorPivot = new THREE.Group();
    doorPivot.position.set(side * 0.42, -0.82, -7.65);
    const doorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.44, 1.45), airlinerWhite);
    doorMesh.position.set(0, -0.22, 0);
    doorPivot.add(doorMesh);
    root.add(doorPivot);
    noseDoors.push({ pivot: doorPivot, side });
  }

  // Main landing gear pivots (left & right wing roots — swing inward into belly wheel wells like real 737)
  const mainGearPivots: Array<{ pivot: THREE.Group; side: number }> = [];
  for (const side of [-1, 1]) {
    const gearPivot = new THREE.Group();
    gearPivot.position.set(side * 2.1, -0.38, 0.45);

    const mainStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 1.48, 10), metalChrome);
    mainStrut.position.set(0, -0.7, 0);
    gearPivot.add(mainStrut);

    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.35, 8), titaniumDark);
    brace.position.set(-side * 0.55, -0.57, 0);
    brace.rotation.z = side * 0.72;
    gearPivot.add(brace);

    for (const offset of [-0.22, 0.22]) {
      const tire = new THREE.Mesh(mainTireGeo, rubberMat);
      tire.position.set(offset, -1.34, 0);
      tire.castShadow = true;
      gearPivot.add(tire);
    }

    root.add(gearPivot);
    mainGearPivots.push({ pivot: gearPivot, side });
  }

  // Scaled Ground Contact Shadow for 737
  const shadowTex = createContactShadowTexture();
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(23, 24), contactShadowMat);
  contactShadow.rotation.x = -Math.PI / 2;

  let currentFlapAngle = 0;
  let gearRetractProgress = 0; // 0 = fully deployed (down), 1 = fully retracted (up)

  const applyGearPose = (progress: number) => {
    const eased = progress * progress * (3 - 2 * progress);
    // Nose gear swings forward/up into nose bay
    noseGearPivot.rotation.x = -eased * 1.62;
    noseGearPivot.position.y = -0.58 + eased * 0.42;
    noseGearPivot.visible = progress < 0.96;

    // Nose bay doors close smoothly as gear stows
    for (let i = 0; i < noseDoors.length; i++) {
      const d = noseDoors[i];
      d.pivot.rotation.z = -d.side * eased * 1.48;
      d.pivot.visible = progress < 0.98;
    }

    // Main gear legs swing inward into belly wing-root wells
    for (let i = 0; i < mainGearPivots.length; i++) {
      const g = mainGearPivots[i];
      g.pivot.rotation.z = -g.side * eased * 1.54;
      g.pivot.position.y = -0.38 + eased * 0.22;
      g.pivot.visible = progress < 0.96;
    }
  };

  const snapLandingGear = (deployed: boolean) => {
    gearRetractProgress = deployed ? 0 : 1;
    applyGearPose(gearRetractProgress);
  };

  const setCockpitViewMode = (isCockpit: boolean) => {
    windshieldGroup.visible = !isCockpit;
  };

  const setCrashedVisual = (crashed: boolean) => {
    if (crashed) {
      airlinerWhite.color.setHex(0xb4bcc7);
      cobaltLivery.color.setHex(0x1e293b);
      exhaustGlowMat.opacity = 0;
      if (enginePods[0]) enginePods[0].rotation.z = 0.26;
      if (enginePods[1]) enginePods[1].rotation.x = -0.22;
    } else {
      airlinerWhite.color.setHex(0xf6f8fc);
      cobaltLivery.color.setHex(0x0c4a8a);
      if (enginePods[0]) enginePods[0].rotation.z = 0;
      if (enginePods[1]) enginePods[1].rotation.x = 0;
    }
  };

  const updateVisuals = (
    dt: number,
    engineRpm: number,
    pitchInput: number,
    rollInput: number,
    yawInput: number,
    flapsDeployed: boolean,
    crashed = false,
    gearDeployed = true,
    lightsOn = true,
    nightFactor = 0,
    elapsed = 0,
  ) => {
    lightsRig.update(elapsed, lightsOn, gearDeployed, nightFactor, crashed);
    const cabinLit = lightsOn && !crashed ? 0.18 + nightFactor * 2.15 : 0;
    cabinTubeMat.emissiveIntensity = cabinLit;
    cockpitGlassMat.emissiveIntensity = lightsOn && !crashed ? nightFactor * 0.55 : 0;

    if (crashed) {
      exhaustGlowMat.opacity = 0;
      return;
    }

    // Spin both turbofan intake rotors smoothly with N1 throttle RPM
    const fanSpeed = 12 + engineRpm * 75;
    for (let i = 0; i < fanRotors.length; i++) {
      fanRotors[i].rotation.z -= fanSpeed * dt;
    }
    exhaustGlowMat.opacity = 0.06 + engineRpm * engineRpm * 0.45;

    // Smooth hydraulic landing gear retraction / extension (~1.8s cycle)
    const targetRetract = gearDeployed ? 0 : 1;
    if (Math.abs(gearRetractProgress - targetRetract) > 0.001) {
      const step = dt * 0.56;
      if (gearRetractProgress < targetRetract) {
        gearRetractProgress = Math.min(targetRetract, gearRetractProgress + step);
      } else {
        gearRetractProgress = Math.max(targetRetract, gearRetractProgress - step);
      }
      applyGearPose(gearRetractProgress);
    }

    // Smoothly deploy trailing-edge Fowler flaps
    const targetFlap = flapsDeployed ? 0.48 : 0;
    currentFlapAngle += (targetFlap - currentFlapAngle) * Math.min(1, dt * 4.5);
    leftFlapGroup.rotation.x = -currentFlapAngle;
    rightFlapGroup.rotation.x = -currentFlapAngle;

    // Control surface deflections
    const maxAileron = 0.34;
    leftAileronGroup.rotation.x = -rollInput * maxAileron;
    rightAileronGroup.rotation.x = rollInput * maxAileron;

    leftElevGroup.rotation.x = pitchInput * 0.32;
    rightElevGroup.rotation.x = pitchInput * 0.32;
    rudder.rotation.y = -yawInput * 0.32;
  };

  const dispose = () => {
    lightsRig.dispose();
    pbr.dispose();
    fuselageTex.dispose();
    cabinEmissiveTex.dispose();
    shadowTex.dispose();
    contactShadow.geometry.dispose();
    contactShadowMat.dispose();
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  };

  return {
    type: 'jet737',
    root,
    contactShadow,
    contactShadowMat,
    setCockpitViewMode,
    setCrashedVisual,
    snapLandingGear,
    setLoadedRockets: () => {},
    setMuzzleFlash: () => {},
    updateVisuals,
    dispose,
  };
}

function createF16FighterModel(isSoftwareGl: boolean): AircraftModel {
  const root = new THREE.Group();
  const pbr = createAircraftPbrTextures(isSoftwareGl ? 1 : 4);
  const panelNormScale = new THREE.Vector2(0.55, 0.55);

  // Authentic USAF two-tone air-superiority fighter grey PBR materials with riveted panel detail
  const upperGrey = new THREE.MeshStandardMaterial({
    color: 0x627082,
    roughness: 0.96,
    metalness: 0.38,
    normalMap: pbr.normalMap,
    normalScale: panelNormScale,
    roughnessMap: pbr.roughnessMap,
  });
  const lowerGrey = new THREE.MeshStandardMaterial({
    color: 0x9aa6b5,
    roughness: 0.98,
    metalness: 0.32,
    normalMap: pbr.normalMap,
    normalScale: panelNormScale,
    roughnessMap: pbr.roughnessMap,
  });
  const radomeMat = new THREE.MeshStandardMaterial({
    color: 0x3b4452,
    roughness: 0.62,
    metalness: 0.18,
  });
  const titaniumNozzle = new THREE.MeshStandardMaterial({
    color: 0x2c333f,
    roughness: 0.78,
    metalness: 0.88,
    normalMap: pbr.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: pbr.roughnessMap,
  });
  const metalChrome = new THREE.MeshStandardMaterial({
    color: 0xd5dde8,
    roughness: 0.45,
    metalness: 0.92,
    roughnessMap: pbr.roughnessMap,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x15181d,
    roughness: 0.92,
    metalness: 0.02,
  });
  const squadronGold = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.34,
    metalness: 0.32,
  });
  const missileWhite = new THREE.MeshStandardMaterial({
    color: 0xeff3f8,
    roughness: 0.32,
    metalness: 0.22,
  });
  const missileStripe = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.35,
    metalness: 0.25,
  });
  const cockpitInterior = new THREE.MeshStandardMaterial({
    color: 0x1a202c,
    roughness: 0.82,
    metalness: 0.15,
  });
  const hudCombinerMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  // Signature F-16 frameless gold-tinted ITO bubble canopy
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0xb08a42,
    roughness: 0.07,
    metalness: 0.28,
    clearcoat: 1.0,
    transparent: true,
    opacity: isSoftwareGl ? 0.52 : 0.44,
    depthWrite: false,
  });
  const afterburnerOuterMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff6b1a).multiplyScalar(2.4),
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const afterburnerCoreMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x93c5fd).multiplyScalar(2.8),
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const muzzleFlashMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xfef08a).multiplyScalar(2.8),
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  // 1. Sleek Blended F-16 Fuselage (14.8m nose-to-nozzle, nose at -Z)
  const mainBodyGeo = new THREE.CylinderGeometry(0.66, 0.78, 8.6, 18);
  mainBodyGeo.rotateX(Math.PI / 2);
  const mainBody = new THREE.Mesh(mainBodyGeo, upperGrey);
  mainBody.scale.set(1.22, 0.84, 1);
  mainBody.position.set(0, 0.06, 0.75);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  root.add(mainBody);

  // Dorsal spine fairing behind canopy
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.42, 5.2), upperGrey);
  spine.position.set(0, 0.56, 1.55);
  spine.castShadow = true;
  root.add(spine);

  // Forward cockpit fuselage taper
  const fwdGeo = new THREE.CylinderGeometry(0.46, 0.68, 3.2, 16);
  fwdGeo.rotateX(Math.PI / 2);
  const fwdFuselage = new THREE.Mesh(fwdGeo, upperGrey);
  fwdFuselage.scale.set(1.12, 0.88, 1);
  fwdFuselage.position.set(0, 0.04, -5.05);
  fwdFuselage.castShadow = true;
  root.add(fwdFuselage);

  // Pointed F-16 Radar Radome Cone + Nose Pitot Probe
  const radomeGeo = new THREE.ConeGeometry(0.48, 2.35, 16);
  radomeGeo.rotateX(-Math.PI / 2);
  const radome = new THREE.Mesh(radomeGeo, radomeMat);
  radome.scale.set(1.06, 0.88, 1);
  radome.position.set(0, 0.02, -7.75);
  radome.castShadow = true;
  root.add(radome);

  const pitotGeo = new THREE.CylinderGeometry(0.015, 0.032, 0.88, 6);
  pitotGeo.rotateX(Math.PI / 2);
  const pitot = new THREE.Mesh(pitotGeo, metalChrome);
  pitot.position.set(0, 0.02, -9.25);
  root.add(pitot);

  // Iconic F-16 Underslung Chin Air Intake Scoop + Dark Throat
  const intakeOuter = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.58, 3.8), lowerGrey);
  intakeOuter.position.set(0, -0.48, -1.95);
  intakeOuter.castShadow = true;
  root.add(intakeOuter);

  const intakeLip = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.62, 0.36), upperGrey);
  intakeLip.position.set(0, -0.48, -3.76);
  intakeLip.rotation.x = 0.24;
  root.add(intakeLip);

  const intakeThroat = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.44, 0.14), cockpitInterior);
  intakeThroat.position.set(0, -0.48, -3.9);
  intakeThroat.rotation.x = 0.24;
  root.add(intakeThroat);

  // 2. Frameless Gold-Tinted Bubble Canopy + Cockpit Interior + HUD Combiner
  const cockpitTub = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.26, 2.15), cockpitInterior);
  cockpitTub.position.set(0, 0.46, -2.95);
  root.add(cockpitTub);

  const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.54, 0.24), cockpitInterior);
  headrest.position.set(0, 0.82, -1.95);
  headrest.rotation.x = -0.25;
  root.add(headrest);

  // Fighter HUD glass combiner visible in Cockpit View
  const hudGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.28), hudCombinerMat);
  hudGlass.position.set(0, 0.88, -3.52);
  hudGlass.rotation.x = -0.35;
  root.add(hudGlass);

  const hudFrame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.34), cockpitInterior);
  hudFrame.position.set(0, 0.68, -3.65);
  root.add(hudFrame);

  const canopyGeo = new THREE.SphereGeometry(0.56, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const canopyGlass = new THREE.Mesh(canopyGeo, canopyMat);
  canopyGlass.scale.set(0.84, 0.92, 3.05);
  canopyGlass.position.set(0, 0.48, -2.75);
  canopyGlass.renderOrder = 4;
  root.add(canopyGlass);

  // 20mm M61 Vulcan Cannon Barrel Port (left wing-root strake) + Muzzle Flash
  const cannonFairingGeo = new THREE.CylinderGeometry(0.085, 0.12, 1.35, 8);
  cannonFairingGeo.rotateX(Math.PI / 2);
  const cannonFairing = new THREE.Mesh(cannonFairingGeo, titaniumNozzle);
  cannonFairing.position.set(-0.88, 0.26, -2.25);
  root.add(cannonFairing);

  const muzzleFlashGroup = new THREE.Group();
  muzzleFlashGroup.position.set(-0.88, 0.26, -3.15);
  const flashConeGeo = new THREE.ConeGeometry(0.24, 1.35, 8);
  flashConeGeo.rotateX(-Math.PI / 2);
  const flashCone = new THREE.Mesh(flashConeGeo, muzzleFlashMat);
  flashCone.position.z = -0.45;
  muzzleFlashGroup.add(flashCone);
  const flashStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), muzzleFlashMat);
  muzzleFlashGroup.add(flashStar);
  muzzleFlashGroup.visible = false;
  root.add(muzzleFlashGroup);

  // 3. Cropped Delta Wings with Blended LERX Strakes, Flaperons & Wingtip Rails
  const leftFlaperon = new THREE.Group();
  const rightFlaperon = new THREE.Group();

  for (const side of [-1, 1]) {
    const wingShape = new THREE.Shape();
    // Root blends forward into LERX strake, sweeping sharply to cropped fighter wingtip
    wingShape.moveTo(0, -3.45); // LERX front blend
    wingShape.lineTo(0.85, -1.65); // leading-edge break
    wingShape.lineTo(4.05, 0.95); // wingtip leading edge
    wingShape.lineTo(4.05, 2.02); // wingtip trailing edge
    wingShape.lineTo(0, 2.22); // root trailing edge
    wingShape.closePath();

    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.13,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    wingGeo.rotateX(Math.PI / 2);
    if (side < 0) wingGeo.scale(-1, 1, 1);

    const wingMesh = new THREE.Mesh(wingGeo, upperGrey);
    wingMesh.position.set(side * 0.78, 0.08, 0.1);
    wingMesh.castShadow = true;
    wingMesh.receiveShadow = true;
    root.add(wingMesh);

    // Animated Trailing-Edge Flaperons (act as both flaps & ailerons like real F-16!)
    const flaperonGeo = new THREE.BoxGeometry(2.75, 0.075, 0.42);
    flaperonGeo.translate(0, 0, 0.21);
    const flaperonMesh = new THREE.Mesh(flaperonGeo, lowerGrey);
    const fHolder = side < 0 ? leftFlaperon : rightFlaperon;
    fHolder.position.set(side * 2.55, 0.03, 2.15);
    fHolder.add(flaperonMesh);
    root.add(fHolder);

    // Wingtip Missile Launch Rail (LAU-129 style)
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 2.05), titaniumNozzle);
    rail.position.set(side * 4.86, 0.02, 1.52);
    root.add(rail);

    // Twin underwing ordnance pylons per wing (inner & outer)
    for (const [px, pz] of [
      [2.15, 0.35],
      [3.35, 0.9],
    ]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.34, 1.25), lowerGrey);
      pylon.position.set(side * px, -0.14, pz);
      root.add(pylon);
    }
  }

  // 6 Mounted Launchable Rockets / Missiles matching AIRCRAFT_SPECS.f16.rocketHardpoints
  const mountedRockets: THREE.Group[] = [];
  const f16Hardpoints = AIRCRAFT_SPECS.f16.rocketHardpoints;
  const rBodyGeo = new THREE.CylinderGeometry(0.075, 0.075, 2.15, 10);
  rBodyGeo.rotateX(Math.PI / 2);
  const rNoseGeo = new THREE.ConeGeometry(0.075, 0.36, 10);
  rNoseGeo.rotateX(-Math.PI / 2);
  const rFinGeo = new THREE.BoxGeometry(0.32, 0.025, 0.28);

  for (let i = 0; i < f16Hardpoints.length; i++) {
    const [hx, hy, hz] = f16Hardpoints[i];
    const mGroup = new THREE.Group();
    mGroup.position.set(hx, hy, hz);

    const body = new THREE.Mesh(rBodyGeo, missileWhite);
    body.castShadow = true;
    mGroup.add(body);

    const nose = new THREE.Mesh(rNoseGeo, radomeMat);
    nose.position.z = -1.25;
    mGroup.add(nose);

    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.16, 10).rotateX(Math.PI / 2),
      i >= 4 ? squadronGold : missileStripe,
    );
    band.position.z = -0.68;
    mGroup.add(band);

    const finH = new THREE.Mesh(rFinGeo, titaniumNozzle);
    finH.position.z = 0.85;
    mGroup.add(finH);

    const finV = new THREE.Mesh(rFinGeo, titaniumNozzle);
    finV.rotation.z = Math.PI / 2;
    finV.position.z = 0.85;
    mGroup.add(finV);

    root.add(mGroup);
    mountedRockets.push(mGroup);
  }

  // 4. All-Moving Swept Horizontal Stabilators, Tall F-16 Vertical Fin & Twin Ventral Strakes
  const leftStabPivot = new THREE.Group();
  const rightStabPivot = new THREE.Group();

  for (const side of [-1, 1]) {
    const stabShape = new THREE.Shape();
    stabShape.moveTo(0, -0.75);
    stabShape.lineTo(2.15, 0.45);
    stabShape.lineTo(2.15, 1.05);
    stabShape.lineTo(0, 1.05);
    stabShape.closePath();

    const stabGeo = new THREE.ExtrudeGeometry(stabShape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 1,
    });
    stabGeo.rotateX(Math.PI / 2);
    if (side < 0) stabGeo.scale(-1, 1, 1);

    const stabMesh = new THREE.Mesh(stabGeo, upperGrey);
    stabMesh.castShadow = true;
    const pivot = side < 0 ? leftStabPivot : rightStabPivot;
    pivot.position.set(side * 0.72, 0.0, 4.35);
    pivot.rotation.z = -side * 0.06; // subtle fighter anhedral
    pivot.add(stabMesh);
    root.add(pivot);

    // Signature F-16 canted ventral stability fins under aft fuselage
    const ventral = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.62, 1.65), lowerGrey);
    ventral.position.set(side * 0.56, -0.58, 3.65);
    ventral.rotation.z = -side * 0.34;
    root.add(ventral);
  }

  // Tall Swept F-16 Single Vertical Stabilizer + Rudder + Squadron Gold Flash
  const vTailShape = new THREE.Shape();
  vTailShape.moveTo(0, 0);
  vTailShape.lineTo(1.75, 2.85);
  vTailShape.lineTo(2.65, 2.85);
  vTailShape.lineTo(2.55, 0);
  vTailShape.closePath();

  const vTailGeo = new THREE.ExtrudeGeometry(vTailShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  vTailGeo.rotateY(-Math.PI / 2);
  vTailGeo.translate(0.07, 0.52, 2.75);
  const vTail = new THREE.Mesh(vTailGeo, upperGrey);
  vTail.castShadow = true;
  root.add(vTail);

  const tailTipFlash = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.28, 0.96), squadronGold);
  tailTipFlash.position.set(0, 3.22, 4.95);
  root.add(tailTipFlash);

  const rudderGeo = new THREE.BoxGeometry(0.1, 2.45, 0.55);
  rudderGeo.translate(0, 0, 0.27);
  const rudder = new THREE.Mesh(rudderGeo, lowerGrey);
  rudder.position.set(0, 1.92, 5.26);
  root.add(rudder);

  // Full Working Viper F-16 Aviation Lights Rig (Wingtip Nav + Strobe, Tail Anti-Collision Beacon, Chin Landing/Taxi SpotLight)
  const lightsRig = createAircraftLightsRig({
    navLeft: [-4.94, 0.12, 0.92],
    navRight: [4.94, 0.12, 0.92],
    navTail: [0, 0.56, 5.38],
    beaconTop: [0, 3.45, 5.28],
    strobes: [
      [-4.94, 0.14, 1.48],
      [4.94, 0.14, 1.48],
    ],
    landingLights: [[-0.58, -0.52, -3.72], [0.58, -0.52, -3.72]],
    spotOrigin: [0, -0.58, -3.85],
    spotTarget: [0, -16, -165],
    scale: 1.05,
  });
  root.add(lightsRig.group);

  // 5. Variable-Geometry Jet Exhaust Nozzle + Dynamic Afterburner Flame Plume
  const nozzleGeo = new THREE.CylinderGeometry(0.52, 0.68, 1.25, 16);
  nozzleGeo.rotateX(Math.PI / 2);
  const nozzle = new THREE.Mesh(nozzleGeo, titaniumNozzle);
  nozzle.position.set(0, 0.04, 5.55);
  nozzle.castShadow = true;
  root.add(nozzle);

  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.055, 8, 18), titaniumNozzle);
  innerRing.position.set(0, 0.04, 6.14);
  root.add(innerRing);

  const afterburnerGroup = new THREE.Group();
  afterburnerGroup.position.set(0, 0.04, 6.12);

  const outerFlameGeo = new THREE.ConeGeometry(0.46, 4.2, 14, 1, true);
  outerFlameGeo.rotateX(Math.PI / 2);
  outerFlameGeo.translate(0, 0, 2.1);
  const outerFlame = new THREE.Mesh(outerFlameGeo, afterburnerOuterMat);
  afterburnerGroup.add(outerFlame);

  const coreFlameGeo = new THREE.ConeGeometry(0.26, 2.6, 12, 1, true);
  coreFlameGeo.rotateX(Math.PI / 2);
  coreFlameGeo.translate(0, 0, 1.3);
  const coreFlame = new THREE.Mesh(coreFlameGeo, afterburnerCoreMat);
  afterburnerGroup.add(coreFlame);

  root.add(afterburnerGroup);

  // 6. Retractable F-16 Tricycle Landing Gear (bottom of tires at y = -1.56 when deployed)
  const mainTireGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.2, 14);
  mainTireGeo.rotateZ(Math.PI / 2);
  const noseTireGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.16, 12);
  noseTireGeo.rotateZ(Math.PI / 2);

  // Nose gear tucked just behind chin intake, swings cleanly backward/up into bay
  const noseGearPivot = new THREE.Group();
  noseGearPivot.position.set(0, -0.56, -2.55);

  const noseStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.85, 8), metalChrome);
  noseStrut.position.set(0, -0.4, 0);
  noseGearPivot.add(noseStrut);

  const noseWheel = new THREE.Mesh(noseTireGeo, rubberMat);
  noseWheel.position.set(0, -0.76, 0);
  noseWheel.castShadow = true;
  noseGearPivot.add(noseWheel);

  const noseLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xfffbeb }),
  );
  noseLight.position.set(0, -0.42, -0.1);
  noseGearPivot.add(noseLight);
  root.add(noseGearPivot);

  // Main landing gear legs (F-16 canted outward from narrow fuselage belly wells)
  const mainGearPivots: Array<{ pivot: THREE.Group; side: number }> = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.72, -0.42, 1.35);

    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.062, 1.05, 8), metalChrome);
    strut.position.set(side * 0.34, -0.44, 0);
    strut.rotation.z = side * 0.56;
    pivot.add(strut);

    const wheel = new THREE.Mesh(mainTireGeo, rubberMat);
    wheel.position.set(side * 0.66, -0.82, 0);
    wheel.castShadow = true;
    pivot.add(wheel);

    const door = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.55, 1.15), lowerGrey);
    door.position.set(side * 0.14, -0.32, 0);
    door.rotation.z = side * 0.3;
    pivot.add(door);

    root.add(pivot);
    mainGearPivots.push({ pivot, side });
  }

  // Contact shadow
  const shadowTex = createContactShadowTexture();
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 16), contactShadowMat);
  contactShadow.rotation.x = -Math.PI / 2;

  let currentFlapAngle = 0;
  let gearRetractProgress = 0;
  let flameTime = 0;

  const applyGearPose = (progress: number) => {
    const eased = progress * progress * (3 - 2 * progress);
    noseGearPivot.rotation.x = eased * 1.58;
    noseGearPivot.position.y = -0.56 + eased * 0.32;
    noseGearPivot.visible = progress < 0.95;

    for (let i = 0; i < mainGearPivots.length; i++) {
      const g = mainGearPivots[i];
      g.pivot.rotation.z = -g.side * eased * 1.48;
      g.pivot.rotation.x = -eased * 0.55;
      g.pivot.position.y = -0.42 + eased * 0.24;
      g.pivot.visible = progress < 0.95;
    }
  };

  const snapLandingGear = (deployed: boolean) => {
    gearRetractProgress = deployed ? 0 : 1;
    applyGearPose(gearRetractProgress);
  };

  const setLoadedRockets = (remaining: number) => {
    // Hardpoints fire in order 0..5, so mounted missiles stay visible for indices >= (6 - remaining)
    const firedCount = Math.max(0, mountedRockets.length - remaining);
    for (let i = 0; i < mountedRockets.length; i++) {
      mountedRockets[i].visible = i >= firedCount;
    }
  };

  const setMuzzleFlash = (active: boolean) => {
    muzzleFlashGroup.visible = active;
    if (active) {
      muzzleFlashGroup.rotation.z = Math.random() * Math.PI * 2;
      const s = 0.8 + Math.random() * 0.55;
      muzzleFlashGroup.scale.set(s, s, 0.85 + Math.random() * 0.5);
    }
  };

  const setCockpitViewMode = (isCockpit: boolean) => {
    canopyGlass.visible = !isCockpit;
    hudGlass.visible = isCockpit;
  };
  hudGlass.visible = false;

  const setCrashedVisual = (crashed: boolean) => {
    if (crashed) {
      upperGrey.color.setHex(0x272c35);
      lowerGrey.color.setHex(0x47505e);
      afterburnerOuterMat.opacity = 0;
      afterburnerCoreMat.opacity = 0;
      muzzleFlashGroup.visible = false;
    } else {
      upperGrey.color.setHex(0x627082);
      lowerGrey.color.setHex(0x9aa6b5);
    }
  };

  const updateVisuals = (
    dt: number,
    engineRpm: number,
    pitchInput: number,
    rollInput: number,
    yawInput: number,
    flapsDeployed: boolean,
    crashed = false,
    gearDeployed = true,
    lightsOn = true,
    nightFactor = 0,
    elapsed = 0,
  ) => {
    lightsRig.update(elapsed, lightsOn, gearDeployed, nightFactor, crashed);
    if (crashed) {
      afterburnerOuterMat.opacity = 0;
      afterburnerCoreMat.opacity = 0;
      muzzleFlashGroup.visible = false;
      return;
    }

    flameTime += dt;

    // Fast fighter hydraulic landing gear retraction (~1.35s)
    const targetRetract = gearDeployed ? 0 : 1;
    if (Math.abs(gearRetractProgress - targetRetract) > 0.001) {
      const step = dt * 0.74;
      if (gearRetractProgress < targetRetract) {
        gearRetractProgress = Math.min(targetRetract, gearRetractProgress + step);
      } else {
        gearRetractProgress = Math.max(targetRetract, gearRetractProgress - step);
      }
      applyGearPose(gearRetractProgress);
    }

    // Dynamic Afterburner Plume (subtle warm glow above 35%, dramatic Mach-diamond flame above 78%)
    const abNorm = THREE.MathUtils.clamp((engineRpm - 0.72) / 0.28, 0, 1);
    const flicker = 0.9 + 0.1 * Math.sin(flameTime * 55) + 0.06 * Math.cos(flameTime * 91);
    if (engineRpm > 0.25) {
      const baseGlow = THREE.MathUtils.clamp((engineRpm - 0.25) / 0.5, 0, 1);
      afterburnerGroup.visible = true;
      outerFlame.scale.set(
        0.55 + abNorm * 0.55,
        0.55 + abNorm * 0.55,
        (0.22 + baseGlow * 0.22 + abNorm * 0.95) * flicker,
      );
      coreFlame.scale.set(
        0.45 + abNorm * 0.55,
        0.45 + abNorm * 0.55,
        (0.18 + abNorm * 0.95) * flicker,
      );
      afterburnerOuterMat.opacity = 0.14 * baseGlow + abNorm * 0.72;
      afterburnerCoreMat.opacity = abNorm * 0.85;
    } else {
      afterburnerGroup.visible = false;
    }

    // Combined Flaperons (trailing-edge flaps + roll control)
    const targetFlap = flapsDeployed ? 0.36 : 0;
    currentFlapAngle += (targetFlap - currentFlapAngle) * Math.min(1, dt * 6);
    const maxRollDefl = 0.34;
    leftFlaperon.rotation.x = -currentFlapAngle - rollInput * maxRollDefl;
    rightFlaperon.rotation.x = -currentFlapAngle + rollInput * maxRollDefl;

    // All-moving horizontal stabilators & rudder
    leftStabPivot.rotation.x = pitchInput * 0.38;
    rightStabPivot.rotation.x = pitchInput * 0.38;
    rudder.rotation.y = -yawInput * 0.36;
  };

  const dispose = () => {
    lightsRig.dispose();
    pbr.dispose();
    shadowTex.dispose();
    contactShadow.geometry.dispose();
    contactShadowMat.dispose();
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  };

  return {
    type: 'f16',
    root,
    contactShadow,
    contactShadowMat,
    setCockpitViewMode,
    setCrashedVisual,
    snapLandingGear,
    setLoadedRockets,
    setMuzzleFlash,
    updateVisuals,
    dispose,
  };
}

export function createAircraftModel(type: AircraftType, isSoftwareGl: boolean): AircraftModel {
  if (type === 'jet737') {
    return createBoeing737Model(isSoftwareGl);
  }
  if (type === 'f16') {
    return createF16FighterModel(isSoftwareGl);
  }
  return createPropAircraftModel(isSoftwareGl);
}
