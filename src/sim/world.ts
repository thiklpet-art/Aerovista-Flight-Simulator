import * as THREE from 'three';
import { createAtmosphericSky } from './atmosphere';
import { createGerstnerWater } from './gerstnerWater';
import { createWorldPbrTextures, type WorldPbrTextures } from './pbrTextures';
import {
  AIRPORT_OBSTACLES,
  groundHeightAt,
  isOnAirportPlateau,
  isOnApron,
  isOnRunway,
  isOnSecondPlateau,
  isOverLake,
  LAKE_LEVEL,
  RUNWAY_LENGTH,
  RUNWAY_SURFACE_Y,
  RUNWAY_WIDTH,
  SECOND_RUNWAY_ELEV,
  SECOND_RUNWAY_LENGTH,
  SECOND_RUNWAY_SURFACE_Y,
  SECOND_RUNWAY_WIDTH,
  SECOND_RUNWAY_X,
  SECOND_RUNWAY_Z,
  WORLD_SIZE,
} from './terrain';
import { createPapiLightSystem, type PapiStatus } from './papiLights';
import type { SkyRingConfig } from './types';
import { createVolumetricCloudSystem } from './volumetricClouds';
import { createWeatherEffects } from './weatherEffects';
import { createAlpineWildlife, isInAlpineClearing } from './wildlife';

export interface RingVisual {
  config: SkyRingConfig;
  group: THREE.Group;
  torusMat: THREE.MeshStandardMaterial;
  haloMat: THREE.MeshBasicMaterial;
  haloMesh: THREE.Mesh;
}

export interface DestructibleBuilding {
  id: number;
  name: string;
  x: number;
  y: number;
  z: number;
  halfW: number;
  height: number;
  halfD: number;
  hp: number;
  maxHp: number;
  intact: boolean;
  isFuel: boolean;
  isWater: boolean;
  obstacleName?: string;
  intactGroup: THREE.Object3D;
  rubbleGroup: THREE.Object3D | null;
  worldCenter: THREE.Vector3;
}

export interface DestroyedBuildingEvent {
  name: string;
  pos: THREE.Vector3;
  isFuel: boolean;
  isWater: boolean;
  size: number;
}

export interface WorldBlastResult {
  destroyedBuildings: DestroyedBuildingEvent[];
  destroyedTreePositions: THREE.Vector3[];
  destroyedTrees: number;
  destroyedBushes: number;
  destroyedRocks: number;
  hitBuilding: boolean;
}

export interface WorldUpdateResult {
  papi: PapiStatus;
  lightningFlash: number;
  justStruckLightning: boolean;
}

export interface WorldHandles {
  group: THREE.Group;
  skyDome: THREE.Mesh;
  rings: RingVisual[];
  cloudsGroup: THREE.Group;
  windsockCone: THREE.Mesh;
  sunDirection: THREE.Vector3;
  moonDirection: THREE.Vector3;
  checkProjectileHitBuilding: (pos: THREE.Vector3, pad?: number) => DestructibleBuilding | null;
  applyBlastDamage: (pos: THREE.Vector3, radius: number, damage: number, isRocket: boolean) => WorldBlastResult;
  getSmokingRuins: () => ReadonlyArray<THREE.Vector3>;
  getDestructionStats: () => { destroyedBuildings: number; totalBuildings: number; destroyedTrees: number };
  resetDestruction: () => void;
  sampleCloudImmersion: (pos: THREE.Vector3, elapsed: number, cloudCoverage: number) => number;
  update: (
    elapsed: number,
    dt: number,
    cameraPos: THREE.Vector3,
    aircraftPos: THREE.Vector3,
    aircraftVel: THREE.Vector3,
    activeRingIndex: number,
    fogDensity: number,
    fogColor: THREE.Color,
    nightFactor: number,
    rainIntensity: number,
    cloudCoverage: number,
  ) => WorldUpdateResult;
  dispose: () => void;
}

export const HORIZON_FOG_COLOR = 0xc9dff2;

function createSeededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Atmospheric sky, Gerstner water, procedural PBR maps, and volumetric clouds live in dedicated shader modules.

function createCirrusTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  const rand = createSeededRandom(8844);
  for (let i = 0; i < 56; i++) {
    const cx = 60 + rand() * 392;
    const cy = 60 + rand() * 392;
    const rx = 45 + rand() * 110;
    const ry = 10 + rand() * 24;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.22 + (rand() - 0.5) * 0.25);
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, rx);
    grad.addColorStop(0, 'rgba(255, 253, 248, 0.26)');
    grad.addColorStop(0.55, 'rgba(236, 245, 255, 0.11)');
    grad.addColorStop(1, 'rgba(236, 245, 255, 0)');
    ctx.fillStyle = grad;
    ctx.scale(1, ry / rx);
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createRunwayTexture(
  maxAnisotropy: number,
  southLabel = '36',
  northLabel = '18',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 2048;
  const ctx = canvas.getContext('2d')!;

  // Weathered dark asphalt base
  ctx.fillStyle = '#2b3038';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle asphalt grain & tire skid variation
  const rand = createSeededRandom(southLabel === '36' ? 42 : 99);
  for (let i = 0; i < 7500; i++) {
    const x = rand() * canvas.width;
    const y = rand() * canvas.height;
    const shade = 34 + Math.floor(rand() * 26);
    ctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 6})`;
    ctx.fillRect(x, y, 2, 4);
  }

  // Rubber touchdown streaks near both thresholds
  const drawSkids = (centerY: number) => {
    const grad = ctx.createRadialGradient(256, centerY, 10, 256, centerY, 155);
    grad.addColorStop(0, 'rgba(14, 16, 20, 0.52)');
    grad.addColorStop(1, 'rgba(14, 16, 20, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(116, centerY - 165, 280, 330);
  };
  drawSkids(360);
  drawSkids(canvas.height - 360);

  // Crisp aviation markings
  ctx.fillStyle = '#eef3f8';

  // Solid side edge stripes
  ctx.fillRect(24, 18, 12, canvas.height - 36);
  ctx.fillRect(canvas.width - 36, 18, 12, canvas.height - 36);

  // Piano-key threshold markings at both ends
  const drawThreshold = (startY: number) => {
    const stripes = 8;
    const totalW = canvas.width - 108;
    const gap = 16;
    const stripeW = (totalW - gap * (stripes - 1)) / stripes;
    for (let i = 0; i < stripes; i++) {
      const x = 54 + i * (stripeW + gap);
      ctx.fillRect(x, startY, stripeW, 96);
    }
  };
  drawThreshold(26);
  drawThreshold(canvas.height - 122);

  // Aiming point blocks
  ctx.fillRect(116, 330, 44, 125);
  ctx.fillRect(canvas.width - 160, 330, 44, 125);
  ctx.fillRect(116, canvas.height - 455, 44, 125);
  ctx.fillRect(canvas.width - 160, canvas.height - 455, 44, 125);

  // Runway designation numbers
  ctx.save();
  ctx.fillStyle = '#f1f5f9';
  ctx.font = '700 84px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(southLabel, canvas.width / 2, canvas.height - 205);
  ctx.translate(canvas.width / 2, 205);
  ctx.rotate(Math.PI);
  ctx.fillText(northLabel, 0, 0);
  ctx.restore();

  // Dashed centerline
  ctx.fillStyle = '#f1f5f9';
  const dashLen = 68;
  const dashGap = 54;
  for (let y = 290; y < canvas.height - 320; y += dashLen + dashGap) {
    ctx.fillRect(canvas.width / 2 - 7, y, 14, dashLen);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createTerrainMesh(pbr: WorldPbrTextures): THREE.Mesh {
  const segs = 230;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  const cGrassLow = new THREE.Color(0x4c7940);
  const cGrassPlateau = new THREE.Color(0x5c894b);
  const cMeadow = new THREE.Color(0x6e9851);
  const cAlpineScree = new THREE.Color(0x7c7567);
  const cRock = new THREE.Color(0x666d76);
  const cSnow = new THREE.Color(0xf2f7fc);
  const cShore = new THREE.Color(0xb8a989);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = groundHeightAt(x, z);
    pos.setY(i, y);

    // Subtle slope estimation for exposed granite cliffs on steep faces
    const hdx = Math.abs(groundHeightAt(x + 12, z) - y);
    const hdz = Math.abs(groundHeightAt(x, z + 12) - y);
    const slope = Math.hypot(hdx, hdz) / 12;

    if (isOnAirportPlateau(x, z)) {
      const mowStripe = Math.sin(x * 0.22) * 0.022;
      c.copy(cGrassPlateau).offsetHSL(0, 0, mowStripe);
    } else if (y < LAKE_LEVEL + 3.5) {
      c.copy(cShore);
    } else if (y < 38) {
      const t = Math.max(0, Math.min(1, y / 38));
      const patch = Math.sin(x * 0.011) * Math.cos(z * 0.011) * 0.035;
      c.copy(cGrassLow).lerp(cMeadow, t).offsetHSL(patch * 0.4, 0, patch);
    } else if (y < 142) {
      const t = (y - 38) / 104;
      c.copy(cMeadow).lerp(cAlpineScree, Math.min(1, t * 1.15));
      if (slope > 0.34) {
        c.lerp(cRock, Math.min(1, (slope - 0.34) * 2.4));
      }
    } else {
      const t = Math.min(1, (y - 142) / 52);
      c.copy(cRock).lerp(cSnow, t);
      if (slope > 0.62) {
        // Steep sheer cliffs stay rocky even near snowy peaks
        c.lerp(cRock, Math.min(0.65, (slope - 0.62) * 1.8));
      }
    }

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    map: pbr.terrain.map,
    normalMap: pbr.terrain.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: pbr.terrain.roughnessMap,
    vertexColors: true,
    roughness: 1.0,
    metalness: 0.03,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

// Shared charred rubble generator so every destroyed building leaves realistic blackened ruins
function createRubblePile(
  w: number,
  d: number,
  seed: number,
  charredMat: THREE.Material,
  ashMat: THREE.Material,
  emberMat: THREE.Material,
): THREE.Group {
  const rand = createSeededRandom(seed);
  const rubble = new THREE.Group();
  rubble.visible = false;

  const scorch = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(w, d) * 0.62, Math.max(w, d) * 0.72, 0.35, 10), ashMat);
  scorch.position.y = 0.16;
  rubble.add(scorch);

  const chunks = 6 + Math.floor(rand() * 4);
  for (let i = 0; i < chunks; i++) {
    const cw = (0.18 + rand() * 0.24) * w;
    const ch = 0.55 + rand() * 1.9;
    const cd = (0.18 + rand() * 0.24) * d;
    const chunk = new THREE.Mesh(
      new THREE.DodecahedronGeometry(Math.max(cw, cd) * 0.55, 0),
      i === 0 ? emberMat : charredMat,
    );
    chunk.position.set((rand() - 0.5) * w * 0.65, ch * 0.42, (rand() - 0.5) * d * 0.65);
    chunk.scale.set(1, ch / Math.max(cw, cd, 0.8), 1);
    chunk.rotation.set(rand() * 1.4, rand() * Math.PI * 2, rand() * 1.4);
    rubble.add(chunk);
  }

  return rubble;
}

interface BuildingRegistry {
  list: DestructibleBuilding[];
  charredMat: THREE.MeshStandardMaterial;
  ashMat: THREE.MeshStandardMaterial;
  emberMat: THREE.MeshBasicMaterial;
  register: (opts: {
    name: string;
    parent: THREE.Group;
    x: number;
    y: number;
    z: number;
    worldX: number;
    worldY: number;
    worldZ: number;
    halfW: number;
    height: number;
    halfD: number;
    maxHp?: number;
    isFuel?: boolean;
    isWater?: boolean;
    obstacleName?: string;
    intactGroup: THREE.Object3D;
    noRubble?: boolean;
  }) => void;
}

function createBuildingRegistry(): BuildingRegistry {
  const list: DestructibleBuilding[] = [];
  const charredMat = new THREE.MeshStandardMaterial({
    color: 0x2a2d33,
    roughness: 0.94,
    metalness: 0.08,
    flatShading: true,
  });
  const ashMat = new THREE.MeshStandardMaterial({
    color: 0x1b1d22,
    roughness: 0.98,
    metalness: 0.02,
  });
  const emberMat = new THREE.MeshBasicMaterial({
    color: 0xc2410c,
  });

  const register: BuildingRegistry['register'] = (opts) => {
    const id = list.length + 1;
    let rubbleGroup: THREE.Group | null = null;
    if (!opts.noRubble) {
      rubbleGroup = createRubblePile(opts.halfW * 2, opts.halfD * 2, 7000 + id * 31, charredMat, ashMat, emberMat);
      rubbleGroup.position.set(opts.x, opts.y, opts.z);
      opts.parent.add(rubbleGroup);
    }

    const hp = opts.maxHp ?? 80;
    list.push({
      id,
      name: opts.name,
      x: opts.worldX,
      y: opts.worldY,
      z: opts.worldZ,
      halfW: opts.halfW,
      height: opts.height,
      halfD: opts.halfD,
      hp,
      maxHp: hp,
      intact: true,
      isFuel: Boolean(opts.isFuel),
      isWater: Boolean(opts.isWater),
      obstacleName: opts.obstacleName,
      intactGroup: opts.intactGroup,
      rubbleGroup,
      worldCenter: new THREE.Vector3(opts.worldX, opts.worldY + opts.height * 0.45, opts.worldZ),
    });
  };

  return { list, charredMat, ashMat, emberMat, register };
}

function createAirportStructures(reg: BuildingRegistry, pbr: WorldPbrTextures): {
  group: THREE.Group;
  windsockCone: THREE.Mesh;
  beaconSpinner: THREE.Group;
  glassMat: THREE.MeshPhysicalMaterial;
} {
  const group = new THREE.Group();

  // Taxiway + apron pad with procedural asphalt PBR maps
  const apronMat = new THREE.MeshStandardMaterial({
    color: 0xaab4c2,
    map: pbr.asphalt.map,
    normalMap: pbr.asphalt.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: pbr.asphalt.roughnessMap,
    roughness: 1.0,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const apronMesh = new THREE.Mesh(new THREE.PlaneGeometry(82, 200), apronMat);
  apronMesh.rotation.x = -Math.PI / 2;
  apronMesh.position.set(58, 0.04, 125);
  apronMesh.receiveShadow = true;
  group.add(apronMesh);

  // Yellow taxiway center stripes & connectors
  const yellowLineMat = new THREE.MeshBasicMaterial({
    color: 0xf5c542,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  for (const tz of [58, 125, 200]) {
    const conn = new THREE.Mesh(new THREE.PlaneGeometry(26, 14), apronMat);
    conn.rotation.x = -Math.PI / 2;
    conn.position.set(22, 0.045, tz);
    conn.receiveShadow = true;
    group.add(conn);

    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(24, 0.65), yellowLineMat);
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(22, 0.052, tz);
    group.add(stripe);
  }

  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xe6edf4,
    map: pbr.corrugatedMetal.map,
    normalMap: pbr.corrugatedMetal.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: pbr.corrugatedMetal.roughnessMap,
    metalnessMap: pbr.corrugatedMetal.metalnessMap,
    roughness: 1.0,
    metalness: 0.65,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x2a4563,
    map: pbr.corrugatedMetal.map,
    normalMap: pbr.corrugatedMetal.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: pbr.corrugatedMetal.roughnessMap,
    metalnessMap: pbr.corrugatedMetal.metalnessMap,
    roughness: 0.9,
    metalness: 0.72,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    color: 0x3b495c,
    normalMap: pbr.corrugatedMetal.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: pbr.corrugatedMetal.roughnessMap,
    roughness: 1.0,
    metalness: 0.42,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xc23c32, roughness: 0.46, metalness: 0.25 });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0xd8e0ea,
    map: pbr.concrete.map,
    normalMap: pbr.concrete.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: pbr.concrete.roughnessMap,
    roughness: 1.0,
    metalness: 0.06,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x163252,
    emissive: new THREE.Color(0xffd27a),
    emissiveIntensity: 0.0,
    roughness: 0.08,
    metalness: 0.28,
    clearcoat: 1.0,
  });

  const buildHangar = (
    name: string,
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    obstacleName?: string,
    doorSide: -1 | 1 = -1,
  ) => {
    const hangar = new THREE.Group();
    hangar.position.set(x, 0, z);

    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    body.position.y = h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    hangar.add(body);

    const roofGeo = new THREE.CylinderGeometry(w * 0.53, w * 0.53, d + 1, 14, 1, false, 0, Math.PI);
    roofGeo.rotateZ(Math.PI / 2);
    roofGeo.rotateY(Math.PI / 2);
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.scale.set(1, 0.36, 1);
    roof.position.y = h - 0.1;
    roof.castShadow = true;
    hangar.add(roof);

    const door = new THREE.Mesh(new THREE.BoxGeometry(0.6, h * 0.74, d * 0.66), doorMat);
    door.position.set(doorSide * (w * 0.5 + 0.05), h * 0.37, 0);
    hangar.add(door);

    const fascia = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.72, d + 0.4), trimMat);
    fascia.position.y = h - 0.4;
    hangar.add(fascia);
    group.add(hangar);

    reg.register({
      name,
      parent: group,
      x,
      y: 0,
      z,
      worldX: x,
      worldY: 0,
      worldZ: z,
      halfW: w * 0.55,
      height: h + 3.2,
      halfD: d * 0.55,
      maxHp: 90,
      obstacleName,
      intactGroup: hangar,
    });
  };

  // Main Hangar, North Hangar, plus West Maintenance Hangar
  buildHangar('Main Hangar', 78, 175, 24, 8.8, 34, 'Main Hangar', -1);
  buildHangar('North Hangar', 78, 56, 20, 7.6, 26, 'North Hangar', -1);
  buildHangar('West Hangar', -74, 140, 22, 8.0, 28, undefined, 1);

  // Airport Passenger Terminal Building (East apron south)
  const terminal = new THREE.Group();
  terminal.position.set(82, 0, 232);
  const termBase = new THREE.Mesh(new THREE.BoxGeometry(22, 8.5, 36), concreteMat);
  termBase.position.y = 4.25;
  termBase.castShadow = true;
  termBase.receiveShadow = true;
  terminal.add(termBase);
  const termGlass = new THREE.Mesh(new THREE.BoxGeometry(22.4, 4.2, 32), glassMat);
  termGlass.position.y = 5.4;
  terminal.add(termGlass);
  const termRoof = new THREE.Mesh(new THREE.BoxGeometry(25, 1.1, 39), roofMat);
  termRoof.position.y = 9.0;
  termRoof.castShadow = true;
  terminal.add(termRoof);
  group.add(terminal);
  reg.register({
    name: 'Airport Terminal',
    parent: group,
    x: 82,
    y: 0,
    z: 232,
    worldX: 82,
    worldY: 0,
    worldZ: 232,
    halfW: 13,
    height: 10,
    halfD: 20,
    maxHp: 100,
    intactGroup: terminal,
  });

  // Airport Fire Station (West side of airfield)
  const fireStation = new THREE.Group();
  fireStation.position.set(-72, 0, 82);
  const fsBody = new THREE.Mesh(new THREE.BoxGeometry(16, 6.2, 22), wallMat);
  fsBody.position.y = 3.1;
  fsBody.castShadow = true;
  fireStation.add(fsBody);
  const fsStripe = new THREE.Mesh(new THREE.BoxGeometry(16.4, 1.4, 22.4), trimMat);
  fsStripe.position.y = 5.5;
  fireStation.add(fsStripe);
  for (const bz of [-6, 0, 6]) {
    const bay = new THREE.Mesh(new THREE.BoxGeometry(0.5, 4.2, 4.2), trimMat);
    bay.position.set(8.05, 2.1, bz);
    fireStation.add(bay);
  }
  group.add(fireStation);
  reg.register({
    name: 'Airport Fire Station',
    parent: group,
    x: -72,
    y: 0,
    z: 82,
    worldX: -72,
    worldY: 0,
    worldZ: 82,
    halfW: 9,
    height: 7.5,
    halfD: 12,
    maxHp: 80,
    intactGroup: fireStation,
  });

  // Airport Radar Dome (West north perimeter)
  const radarStation = new THREE.Group();
  radarStation.position.set(-76, 0, -48);
  const radPedestal = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5.2, 11, 10), concreteMat);
  radPedestal.position.y = 5.5;
  radPedestal.castShadow = true;
  radarStation.add(radPedestal);
  const radDome = new THREE.Mesh(new THREE.SphereGeometry(5.6, 14, 12), wallMat);
  radDome.position.y = 14.5;
  radDome.castShadow = true;
  radarStation.add(radDome);
  group.add(radarStation);
  reg.register({
    name: 'Airport Radar Dome',
    parent: group,
    x: -76,
    y: 0,
    z: -48,
    worldX: -76,
    worldY: 0,
    worldZ: -48,
    halfW: 6.5,
    height: 20,
    halfD: 6.5,
    maxHp: 75,
    intactGroup: radarStation,
  });

  // Aviation Fuel Depot Tanks beside North Hangar (high-explosive targets!)
  const tankMat = new THREE.MeshStandardMaterial({ color: 0xe6edf4, roughness: 0.38, metalness: 0.48 });
  for (let i = 0; i < 3; i++) {
    const tz = 18 + i * 8.2;
    const tank = new THREE.Group();
    tank.position.set(82, 0, tz);
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 9.2, 14), tankMat);
    cyl.rotation.z = Math.PI / 2;
    cyl.position.y = 2.9;
    cyl.castShadow = true;
    tank.add(cyl);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.35, 1.1, 14), trimMat);
    band.rotation.z = Math.PI / 2;
    band.position.y = 2.9;
    tank.add(band);

    for (const sx of [-3.0, 3.0]) {
      const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.5, 3.4), doorMat);
      cradle.position.set(sx, 0.75, 0);
      tank.add(cradle);
    }
    group.add(tank);

    reg.register({
      name: `Aviation Fuel Tank ${i + 1}`,
      parent: group,
      x: 82,
      y: 0,
      z: tz,
      worldX: 82,
      worldY: 0,
      worldZ: tz,
      halfW: 5.4,
      height: 5.6,
      halfD: 3.2,
      maxHp: 45,
      isFuel: true,
      intactGroup: tank,
    });
  }

  // Control Tower with rotating green/white airport beacon
  const tower = new THREE.Group();
  tower.position.set(74, 0, 108);

  const baseBlock = new THREE.Mesh(new THREE.BoxGeometry(14, 5.2, 16), concreteMat);
  baseBlock.position.y = 2.6;
  baseBlock.castShadow = true;
  baseBlock.receiveShadow = true;
  tower.add(baseBlock);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 3.4, 16, 8), concreteMat);
  shaft.position.y = 13.2;
  shaft.castShadow = true;
  tower.add(shaft);

  const cabDeck = new THREE.Mesh(new THREE.CylinderGeometry(5.1, 3.4, 1.4, 8), roofMat);
  cabDeck.position.y = 21.6;
  tower.add(cabDeck);

  const cabGlass = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 4.7, 3.5, 8), glassMat);
  cabGlass.position.y = 23.8;
  tower.add(cabGlass);

  const cabRoof = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 6.0, 1.2, 8), roofMat);
  cabRoof.position.y = 26.0;
  cabRoof.castShadow = true;
  tower.add(cabRoof);

  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.15, 4.4, 6), trimMat);
  antenna.position.y = 28.4;
  tower.add(antenna);

  const beaconSpinner = new THREE.Group();
  beaconSpinner.position.y = 30.8;
  const beaconBar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.45, 0.45), doorMat);
  beaconSpinner.add(beaconBar);
  const greenLens = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 10, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0x34d399).multiplyScalar(2.4), toneMapped: false }),
  );
  greenLens.position.x = 0.72;
  beaconSpinner.add(greenLens);
  const whiteLens = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 10, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfef9c3).multiplyScalar(2.6), toneMapped: false }),
  );
  whiteLens.position.x = -0.72;
  beaconSpinner.add(whiteLens);
  tower.add(beaconSpinner);

  group.add(tower);
  reg.register({
    name: 'Control Tower',
    parent: group,
    x: 74,
    y: 0,
    z: 108,
    worldX: 74,
    worldY: 0,
    worldZ: 108,
    halfW: 8.5,
    height: 31,
    halfD: 9.0,
    maxHp: 90,
    obstacleName: 'Control Tower',
    intactGroup: tower,
  });

  // Dynamic ICAO 4-light optical PAPI units are mounted across all 4 runway ends by createPapiLightSystem()

  // Windsock near runway threshold
  const windsockGroup = new THREE.Group();
  windsockGroup.position.set(-28, 0, 185);
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.14, 6.2, 6),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5, metalness: 0.4 }),
  );
  pole.position.y = 3.1;
  windsockGroup.add(pole);

  const sockGeo = new THREE.ConeGeometry(0.55, 2.8, 8, 1, true);
  sockGeo.rotateZ(-Math.PI / 2);
  sockGeo.translate(1.4, 0, 0);
  const windsockCone = new THREE.Mesh(
    sockGeo,
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.7,
      side: THREE.DoubleSide,
    }),
  );
  windsockCone.position.set(0, 6.0, 0);
  windsockGroup.add(windsockCone);
  group.add(windsockGroup);

  return { group, windsockCone, beaconSpinner, glassMat };
}

function createLakesideVillageAndTargets(
  reg: BuildingRegistry,
  pbr: WorldPbrTextures,
): { group: THREE.Group; boats: THREE.Group[] } {
  const group = new THREE.Group();
  const boats: THREE.Group[] = [];

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0xa47a54,
    map: pbr.timber.map,
    normalMap: pbr.timber.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: pbr.timber.roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
  });
  const chaletWallMat = new THREE.MeshStandardMaterial({
    color: 0xf4ede0,
    map: pbr.concrete.map,
    normalMap: pbr.concrete.normalMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughnessMap: pbr.concrete.roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
  });
  const timberMat = new THREE.MeshStandardMaterial({
    color: 0x8b5d38,
    map: pbr.timber.map,
    normalMap: pbr.timber.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: pbr.timber.roughnessMap,
    roughness: 1.0,
    metalness: 0.05,
  });
  const chaletRoofMat = new THREE.MeshStandardMaterial({
    color: 0xa63c2f,
    map: pbr.roofTiles.map,
    normalMap: pbr.roofTiles.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: pbr.roofTiles.roughnessMap,
    roughness: 1.0,
    metalness: 0.1,
  });
  const slateRoofMat = new THREE.MeshStandardMaterial({
    color: 0x455469,
    map: pbr.roofTiles.map,
    normalMap: pbr.roofTiles.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: pbr.roofTiles.roughnessMap,
    roughness: 1.0,
    metalness: 0.18,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0xb2bcc8,
    map: pbr.concrete.map,
    normalMap: pbr.concrete.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: pbr.concrete.roughnessMap,
    roughness: 1.0,
    metalness: 0.08,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x526278,
    map: pbr.corrugatedMetal.map,
    normalMap: pbr.corrugatedMetal.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: pbr.corrugatedMetal.roughnessMap,
    metalnessMap: pbr.corrugatedMetal.metalnessMap,
    roughness: 0.9,
    metalness: 0.78,
  });
  const siloWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xe6eef6,
    normalMap: pbr.corrugatedMetal.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: pbr.corrugatedMetal.roughnessMap,
    roughness: 0.85,
    metalness: 0.48,
  });
  const dangerRedMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45, metalness: 0.25 });
  const barnRedMat = new THREE.MeshStandardMaterial({
    color: 0xb53737,
    map: pbr.timber.map,
    normalMap: pbr.timber.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: pbr.timber.roughnessMap,
    roughness: 1.0,
    metalness: 0.06,
  });
  const warmWinMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xfde68a).multiplyScalar(1.65),
    toneMapped: false,
  });

  // 1. Wooden Lakeside Pier jutting into Alpine Lake from western shore (destructible!)
  const pier = new THREE.Group();
  const pierX = 338;
  const pierZ = -260;
  pier.position.set(pierX, LAKE_LEVEL, pierZ);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(28, 0.45, 5.2), woodMat);
  deck.position.set(10, 0.9, 0);
  deck.receiveShadow = true;
  pier.add(deck);
  for (let i = 0; i < 6; i++) {
    for (const sz of [-2.1, 2.1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 4.2, 6), woodMat);
      post.position.set(-2 + i * 5, -0.5, sz);
      pier.add(post);
    }
  }
  group.add(pier);
  reg.register({
    name: 'Lakeside Pier',
    parent: group,
    x: pierX + 10,
    y: LAKE_LEVEL,
    z: pierZ,
    worldX: pierX + 10,
    worldY: LAKE_LEVEL,
    worldZ: pierZ,
    halfW: 15,
    height: 3.5,
    halfD: 4,
    maxHp: 55,
    isWater: true,
    noRubble: true,
    intactGroup: pier,
  });

  // 2. Expanded Alpine Lakeside Town & Valley Chalets (20 destructible chalets)
  const chaletCoords: Array<[number, number, number]> = [
    [250, -240, 0.3],
    [272, -210, 0.12],
    [245, -185, -0.2],
    [285, -155, 0.45],
    [262, -295, -0.15],
    [232, -325, 0.25],
    [295, -355, -0.35],
    [215, -268, 0.1],
    [325, -420, 0.5],
    [358, -460, 0.2],
    [208, -142, -0.1],
    [238, -112, 0.22],
    [305, -265, 0.05],
    [195, -365, -0.4],
    [-225, -190, 0.4],
    [-255, -230, -0.25],
    [-238, -280, 0.15],
    [-275, -150, 0.55],
    [-210, -330, -0.18],
    [275, 195, 0.2],
  ];

  chaletCoords.forEach(([x, z, rot], idx) => {
    const y = groundHeightAt(x, z);
    if (y < LAKE_LEVEL + 2) return;

    const chalet = new THREE.Group();
    chalet.position.set(x, y - 0.5, z);
    chalet.rotation.y = rot;

    const w = 9.5 + (idx % 3) * 2.4;
    const d = 11.5 + ((idx + 1) % 3) * 2.1;
    const h = 5.6 + (idx % 2) * 1.6;

    const stoneBase = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 2.2, d + 0.4), slateRoofMat);
    stoneBase.position.y = 1.1;
    chalet.add(stoneBase);

    const upper = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), idx % 2 === 0 ? chaletWallMat : timberMat);
    upper.position.y = 2.2 + h * 0.5;
    upper.castShadow = true;
    upper.receiveShadow = true;
    chalet.add(upper);

    const roofGeo = new THREE.ConeGeometry(Math.max(w, d) * 0.78, 4.6, 4);
    roofGeo.rotateY(Math.PI / 4);
    const roof = new THREE.Mesh(roofGeo, idx % 3 === 0 ? slateRoofMat : chaletRoofMat);
    roof.position.y = 2.2 + h + 2.2;
    roof.castShadow = true;
    chalet.add(roof);

    const win = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 1.4, 2.2), warmWinMat);
    win.position.set(0, 4.6, 0);
    chalet.add(win);

    group.add(chalet);
    reg.register({
      name: `Alpine Chalet #${idx + 1}`,
      parent: group,
      x,
      y,
      z,
      worldX: x,
      worldY: y,
      worldZ: z,
      halfW: w * 0.58,
      height: h + 6.5,
      halfD: d * 0.58,
      maxHp: 55,
      intactGroup: chalet,
    });
  });

  // 3. Grand Lakeside Resort Lodge & Village Bell-Tower Chapel
  const lodgeX = 285;
  const lodgeZ = -245;
  const lodgeY = groundHeightAt(lodgeX, lodgeZ);
  if (lodgeY >= LAKE_LEVEL + 2) {
    const lodge = new THREE.Group();
    lodge.position.set(lodgeX, lodgeY - 0.5, lodgeZ);
    const lBody = new THREE.Mesh(new THREE.BoxGeometry(26, 13, 18), chaletWallMat);
    lBody.position.y = 6.5;
    lBody.castShadow = true;
    lodge.add(lBody);
    const lRoof = new THREE.Mesh(new THREE.ConeGeometry(20, 6.5, 4).rotateY(Math.PI / 4), chaletRoofMat);
    lRoof.scale.set(1.15, 1, 0.85);
    lRoof.position.y = 16.0;
    lRoof.castShadow = true;
    lodge.add(lRoof);
    const lWins = new THREE.Mesh(new THREE.BoxGeometry(26.2, 1.8, 12), warmWinMat);
    lWins.position.y = 8.5;
    lodge.add(lWins);
    group.add(lodge);
    reg.register({
      name: 'Grand Lakeside Lodge',
      parent: group,
      x: lodgeX,
      y: lodgeY,
      z: lodgeZ,
      worldX: lodgeX,
      worldY: lodgeY,
      worldZ: lodgeZ,
      halfW: 14,
      height: 19,
      halfD: 10,
      maxHp: 95,
      intactGroup: lodge,
    });
  }

  const chapelX = 228;
  const chapelZ = -218;
  const chapelY = groundHeightAt(chapelX, chapelZ);
  if (chapelY >= LAKE_LEVEL + 2) {
    const chapel = new THREE.Group();
    chapel.position.set(chapelX, chapelY - 0.5, chapelZ);
    const nave = new THREE.Mesh(new THREE.BoxGeometry(11, 7.5, 18), chaletWallMat);
    nave.position.y = 3.75;
    nave.castShadow = true;
    chapel.add(nave);
    const steepleBase = new THREE.Mesh(new THREE.BoxGeometry(5.2, 16, 5.2), chaletWallMat);
    steepleBase.position.set(0, 8, -7);
    steepleBase.castShadow = true;
    chapel.add(steepleBase);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(3.8, 11, 4).rotateY(Math.PI / 4), slateRoofMat);
    spire.position.set(0, 21.5, -7);
    spire.castShadow = true;
    chapel.add(spire);
    group.add(chapel);
    reg.register({
      name: 'Village Bell Tower',
      parent: group,
      x: chapelX,
      y: chapelY,
      z: chapelZ,
      worldX: chapelX,
      worldY: chapelY,
      worldZ: chapelZ,
      halfW: 7,
      height: 27,
      halfD: 10,
      maxHp: 80,
      intactGroup: chapel,
    });
  }

  // 4. West Valley Industrial Depot, Fuel Farm & Military Radar Compound (prime F-16 strike zone!)
  const buildWarehouse = (name: string, x: number, z: number, w: number, h: number, d: number, rot = 0) => {
    const y = groundHeightAt(x, z);
    if (y < LAKE_LEVEL + 2) return;
    const wh = new THREE.Group();
    wh.position.set(x, y - 0.4, z);
    wh.rotation.y = rot;

    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), concreteMat);
    body.position.y = h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    wh.add(body);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 1.2, 1.2, d + 1.2), slateRoofMat);
    roof.position.y = h + 0.5;
    roof.castShadow = true;
    wh.add(roof);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 1.1, d + 0.3), dangerRedMat);
    stripe.position.y = h - 1.1;
    wh.add(stripe);

    group.add(wh);
    reg.register({
      name,
      parent: group,
      x,
      y,
      z,
      worldX: x,
      worldY: y,
      worldZ: z,
      halfW: w * 0.55,
      height: h + 1.5,
      halfD: d * 0.55,
      maxHp: 85,
      intactGroup: wh,
    });
  };

  const buildFuelSilo = (name: string, x: number, z: number, radius = 6.5, height = 13) => {
    const y = groundHeightAt(x, z);
    if (y < LAKE_LEVEL + 2) return;
    const silo = new THREE.Group();
    silo.position.set(x, y - 0.4, z);

    const tank = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 16), siloWhiteMat);
    tank.position.y = height * 0.5;
    tank.castShadow = true;
    tank.receiveShadow = true;
    silo.add(tank);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.14, radius + 0.14, 1.6, 16), dangerRedMat);
    band.position.y = height * 0.72;
    silo.add(band);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(radius + 0.25, 2.4, 16), steelMat);
    cap.position.y = height + 1.2;
    silo.add(cap);

    group.add(silo);
    reg.register({
      name,
      parent: group,
      x,
      y,
      z,
      worldX: x,
      worldY: y,
      worldZ: z,
      halfW: radius + 0.8,
      height: height + 2.6,
      halfD: radius + 0.8,
      maxHp: 45,
      isFuel: true,
      intactGroup: silo,
    });
  };

  const buildRadarTower = (name: string, x: number, z: number) => {
    const y = groundHeightAt(x, z);
    if (y < LAKE_LEVEL + 2) return;
    const rt = new THREE.Group();
    rt.position.set(x, y - 0.4, z);

    const bunker = new THREE.Mesh(new THREE.BoxGeometry(12, 5.5, 12), concreteMat);
    bunker.position.y = 2.75;
    bunker.castShadow = true;
    rt.add(bunker);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 2.2, 17, 6), steelMat);
    mast.position.y = 13.5;
    mast.castShadow = true;
    rt.add(mast);

    const dish = new THREE.Mesh(new THREE.SphereGeometry(4.4, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.48), siloWhiteMat);
    dish.position.set(0, 23.5, 0);
    dish.rotation.x = 0.85;
    rt.add(dish);

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 8), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
    beacon.position.y = 26.5;
    rt.add(beacon);

    group.add(rt);
    reg.register({
      name,
      parent: group,
      x,
      y,
      z,
      worldX: x,
      worldY: y,
      worldZ: z,
      halfW: 7,
      height: 27,
      halfD: 7,
      maxHp: 70,
      intactGroup: rt,
    });
  };

  const buildFarmBarn = (name: string, x: number, z: number, rot = 0) => {
    const y = groundHeightAt(x, z);
    if (y < LAKE_LEVEL + 2) return;
    const farm = new THREE.Group();
    farm.position.set(x, y - 0.5, z);
    farm.rotation.y = rot;

    const barn = new THREE.Mesh(new THREE.BoxGeometry(14, 8.2, 22), barnRedMat);
    barn.position.y = 4.1;
    barn.castShadow = true;
    farm.add(barn);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(14, 5.5, 4).rotateY(Math.PI / 4), slateRoofMat);
    roof.scale.set(0.85, 1, 1.3);
    roof.position.y = 10.8;
    roof.castShadow = true;
    farm.add(roof);

    const grainSilo = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 15, 12), siloWhiteMat);
    grainSilo.position.set(9.8, 7.5, -5);
    grainSilo.castShadow = true;
    farm.add(grainSilo);

    const siloDome = new THREE.Mesh(new THREE.SphereGeometry(3.2, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), steelMat);
    siloDome.position.set(9.8, 15, -5);
    farm.add(siloDome);

    group.add(farm);
    reg.register({
      name,
      parent: group,
      x,
      y,
      z,
      worldX: x,
      worldY: y,
      worldZ: z,
      halfW: 13,
      height: 18,
      halfD: 12,
      maxHp: 70,
      intactGroup: farm,
    });
  };

  // West Valley Industrial & Radar Depot (immediately visible left of Runway 36!)
  buildWarehouse('West Depot Warehouse A', -320, 120, 26, 9.5, 40, 0.08);
  buildWarehouse('West Depot Warehouse B', -375, 165, 22, 8.5, 34, -0.05);
  buildWarehouse('Logistics Bunker', -310, 48, 18, 6.8, 22, 0.12);
  buildWarehouse('Command Barracks', -415, 92, 16, 7.2, 28, 0.25);
  buildFuelSilo('Fuel Silo Alpha', -345, -18, 7.2, 14);
  buildFuelSilo('Fuel Silo Bravo', -372, -32, 7.2, 14);
  buildFuelSilo('Fuel Silo Charlie', -348, -48, 7.2, 14);
  buildRadarTower('West Valley Radar Array', -435, -15);
  buildRadarTower('North Ridge Radar Station', -285, -490);

  // East Timber Mill & Lakeside Industrial Pier Shed
  buildWarehouse('Lakeside Timber Mill', 310, 45, 22, 8.2, 32, -0.2);
  buildFuelSilo('East Valley Storage Tank', 345, 90, 6.2, 12);

  // Scenic Valley Farmsteads & Barns around the Sky Ring circuit
  buildFarmBarn('North Meadow Farm', -160, -680, 0.4);
  buildFarmBarn('Lakeshore Ranch', 420, 320, -0.35);
  buildFarmBarn('South Valley Farm', -240, 520, 0.22);
  buildFarmBarn('Foothill Timber Barn', 190, 590, -0.5);

  // High-Visibility Ridge Communications Watchtowers along flight paths
  buildRadarTower('South Ridge Relay Tower', 180, 820);
  buildRadarTower('East Peak Watchtower', 890, -520);
  buildRadarTower('Canyon Pass Radar Tower', -680, -960);

  // 5. Sailboats gliding gently across Alpine Lake (also destructible by rockets & cannon!)
  const hullMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.15 });
  const sailMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.75,
    side: THREE.DoubleSide,
  });
  const redSailMat = new THREE.MeshStandardMaterial({
    color: 0xd9483b,
    roughness: 0.75,
    side: THREE.DoubleSide,
  });

  const boatPositions: Array<[number, number, number]> = [
    [520, -240, 0.4],
    [640, -330, -0.8],
    [710, -180, 1.3],
    [580, -450, 2.1],
    [470, -340, -1.5],
  ];

  boatPositions.forEach(([bx, bz, rot], idx) => {
    const boat = new THREE.Group();
    boat.position.set(bx, LAKE_LEVEL + 0.15, bz);
    boat.rotation.y = rot;

    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.1, 8.2), hullMat);
    hull.position.y = 0.35;
    boat.add(hull);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 9.5, 6), timberMat);
    mast.position.set(0, 5.1, 0.3);
    boat.add(mast);

    const sailShape = new THREE.Shape();
    sailShape.moveTo(0, 0);
    sailShape.lineTo(4.2, 0.4);
    sailShape.lineTo(0, 8.2);
    sailShape.closePath();
    const sailGeo = new THREE.ShapeGeometry(sailShape);
    sailGeo.rotateY(Math.PI / 2);
    const sail = new THREE.Mesh(sailGeo, idx % 2 === 0 ? sailMat : redSailMat);
    sail.position.set(0, 1.4, 0.2);
    boat.add(sail);

    group.add(boat);
    boats.push(boat);
    reg.register({
      name: `Lake Sailboat #${idx + 1}`,
      parent: group,
      x: bx,
      y: LAKE_LEVEL,
      z: bz,
      worldX: bx,
      worldY: LAKE_LEVEL,
      worldZ: bz,
      halfW: 4.5,
      height: 10,
      halfD: 5.5,
      maxHp: 35,
      isWater: true,
      noRubble: true,
      intactGroup: boat,
    });
  });

  return { group, boats };
}

function createRunwayEdgeLights(): THREE.InstancedMesh {
  const spacing = 40;
  const countPerSide = Math.floor(RUNWAY_LENGTH / spacing) + 1;
  const thresholdLights = 10;
  const total = countPerSide * 2 + thresholdLights;

  const bulbGeo = new THREE.CylinderGeometry(0.26, 0.34, 0.65, 6);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const inst = new THREE.InstancedMesh(bulbGeo, bulbMat, total);

  const dummy = new THREE.Object3D();
  const white = new THREE.Color(0xfff7dc).multiplyScalar(2.1);
  const amber = new THREE.Color(0xfbbf24).multiplyScalar(2.2);
  const green = new THREE.Color(0x34d399).multiplyScalar(2.2);
  const red = new THREE.Color(0xf87171).multiplyScalar(2.2);

  let idx = 0;
  const halfL = RUNWAY_LENGTH * 0.5;
  const edgeX = RUNWAY_WIDTH * 0.5 + 1.8;

  for (let i = 0; i < countPerSide; i++) {
    const z = -halfL + i * spacing;
    const isCautionZone = z < -halfL + 130 || z > halfL - 130;
    for (const side of [-1, 1]) {
      dummy.position.set(side * edgeX, 0.34, z);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      inst.setColorAt(idx, isCautionZone ? amber : white);
      idx++;
    }
  }

  for (let i = 0; i < 5; i++) {
    const x = -10 + i * 5;
    dummy.position.set(x, 0.32, halfL + 1.5);
    dummy.updateMatrix();
    inst.setMatrixAt(idx, dummy.matrix);
    inst.setColorAt(idx, green);
    idx++;

    dummy.position.set(x, 0.32, -halfL - 1.5);
    dummy.updateMatrix();
    inst.setMatrixAt(idx, dummy.matrix);
    inst.setColorAt(idx, red);
    idx++;
  }

  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.computeBoundingSphere();
  return inst;
}

function createSecondMountainAirstrip(
  secondRunwayTex: THREE.CanvasTexture,
  reg: BuildingRegistry,
  pbr: WorldPbrTextures,
): {
  group: THREE.Group;
  outpostBeacon: THREE.Group;
} {
  const group = new THREE.Group();
  group.position.set(SECOND_RUNWAY_X, SECOND_RUNWAY_ELEV, SECOND_RUNWAY_Z);

  // East-West Runway 09/27 surface with asphalt PBR normal & roughness maps
  const rwyMat = new THREE.MeshStandardMaterial({
    map: secondRunwayTex,
    normalMap: pbr.asphalt.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: pbr.asphalt.roughnessMap,
    roughness: 1.0,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const rwyGeo = new THREE.PlaneGeometry(SECOND_RUNWAY_WIDTH, SECOND_RUNWAY_LENGTH);
  rwyGeo.rotateX(-Math.PI / 2);
  rwyGeo.rotateY(-Math.PI / 2);
  const rwyMesh = new THREE.Mesh(rwyGeo, rwyMat);
  rwyMesh.position.y = SECOND_RUNWAY_SURFACE_Y - SECOND_RUNWAY_ELEV;
  rwyMesh.receiveShadow = true;
  group.add(rwyMesh);

  // Runway 09/27 Edge & Threshold Lights
  const spacing = 40;
  const countPerSide = Math.floor(SECOND_RUNWAY_LENGTH / spacing) + 1;
  const total = countPerSide * 2 + 10;
  const bulbGeo = new THREE.CylinderGeometry(0.28, 0.36, 0.72, 6);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const lights = new THREE.InstancedMesh(bulbGeo, bulbMat, total);

  const dummy = new THREE.Object3D();
  const white = new THREE.Color(0xfff7dc).multiplyScalar(2.1);
  const amber = new THREE.Color(0xfbbf24).multiplyScalar(2.2);
  const green = new THREE.Color(0x34d399).multiplyScalar(2.2);
  const red = new THREE.Color(0xf87171).multiplyScalar(2.2);

  let idx = 0;
  const halfL = SECOND_RUNWAY_LENGTH * 0.5;
  const edgeZ = SECOND_RUNWAY_WIDTH * 0.5 + 1.8;

  for (let i = 0; i < countPerSide; i++) {
    const x = -halfL + i * spacing;
    const caution = x < -halfL + 115 || x > halfL - 115;
    for (const side of [-1, 1]) {
      dummy.position.set(x, 0.38, side * edgeZ);
      dummy.updateMatrix();
      lights.setMatrixAt(idx, dummy.matrix);
      lights.setColorAt(idx, caution ? amber : white);
      idx++;
    }
  }
  for (let i = 0; i < 5; i++) {
    const z = -9 + i * 4.5;
    dummy.position.set(-halfL - 1.5, 0.36, z);
    dummy.updateMatrix();
    lights.setMatrixAt(idx, dummy.matrix);
    lights.setColorAt(idx, green);
    idx++;

    dummy.position.set(halfL + 1.5, 0.36, z);
    dummy.updateMatrix();
    lights.setMatrixAt(idx, dummy.matrix);
    lights.setColorAt(idx, red);
    idx++;
  }
  lights.instanceMatrix.needsUpdate = true;
  if (lights.instanceColor) lights.instanceColor.needsUpdate = true;
  lights.computeBoundingSphere();
  group.add(lights);

  // Small concrete apron & taxiway connector on north side (-Z)
  const apronMat = new THREE.MeshStandardMaterial({
    color: 0xaab4c2,
    map: pbr.asphalt.map,
    normalMap: pbr.asphalt.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: pbr.asphalt.roughnessMap,
    roughness: 1.0,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(110, 56), apronMat);
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(-36, 0.04, -44);
  apron.receiveShadow = true;
  group.add(apron);

  const connector = new THREE.Mesh(new THREE.PlaneGeometry(14, 24), apronMat);
  connector.rotation.x = -Math.PI / 2;
  connector.position.set(-20, 0.045, -18);
  group.add(connector);

  const timberWall = new THREE.MeshStandardMaterial({
    color: 0xa8774e,
    map: pbr.timber.map,
    normalMap: pbr.timber.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: pbr.timber.roughnessMap,
    roughness: 1.0,
    metalness: 0.05,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x2a4460,
    map: pbr.corrugatedMetal.map,
    normalMap: pbr.corrugatedMetal.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: pbr.corrugatedMetal.roughnessMap,
    metalnessMap: pbr.corrugatedMetal.metalnessMap,
    roughness: 0.9,
    metalness: 0.65,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    color: 0x354252,
    normalMap: pbr.corrugatedMetal.normalMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughnessMap: pbr.corrugatedMetal.roughnessMap,
    roughness: 1.0,
    metalness: 0.35,
  });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.5, metalness: 0.2 });
  const siloMat = new THREE.MeshStandardMaterial({
    color: 0xe6edf4,
    normalMap: pbr.corrugatedMetal.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: pbr.corrugatedMetal.roughnessMap,
    roughness: 0.85,
    metalness: 0.5,
  });
  const redBandMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45, metalness: 0.25 });

  // Alpine Backcountry Outpost Hangar (destructible!)
  const hangar = new THREE.Group();
  hangar.position.set(-60, 0, -64);
  const body = new THREE.Mesh(new THREE.BoxGeometry(28, 7.6, 22), timberWall);
  body.position.y = 3.8;
  body.castShadow = true;
  body.receiveShadow = true;
  hangar.add(body);
  const roofGeo = new THREE.ConeGeometry(19.5, 5.2, 4);
  roofGeo.rotateY(Math.PI / 4);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.scale.set(1.15, 1, 0.9);
  roof.position.y = 10.1;
  roof.castShadow = true;
  hangar.add(roof);
  const door = new THREE.Mesh(new THREE.BoxGeometry(19, 5.8, 0.55), doorMat);
  door.position.set(0, 2.9, 11.05);
  hangar.add(door);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(28.5, 0.65, 22.5), accentMat);
  trim.position.y = 7.3;
  hangar.add(trim);
  group.add(hangar);
  reg.register({
    name: 'Mountain Outpost Hangar',
    parent: group,
    x: -60,
    y: 0,
    z: -64,
    worldX: SECOND_RUNWAY_X - 60,
    worldY: SECOND_RUNWAY_ELEV,
    worldZ: SECOND_RUNWAY_Z - 64,
    halfW: 15,
    height: 12,
    halfD: 12,
    maxHp: 90,
    obstacleName: 'Mountain Outpost Hangar',
    intactGroup: hangar,
  });

  // Outpost Supply Barracks (east of hangar)
  const barracks = new THREE.Group();
  barracks.position.set(22, 0, -64);
  const bBody = new THREE.Mesh(new THREE.BoxGeometry(24, 6.2, 14), timberWall);
  bBody.position.y = 3.1;
  bBody.castShadow = true;
  barracks.add(bBody);
  const bRoof = new THREE.Mesh(new THREE.BoxGeometry(25.5, 1.0, 15.5), roofMat);
  bRoof.position.y = 6.6;
  barracks.add(bRoof);
  group.add(barracks);
  reg.register({
    name: 'Outpost Supply Barracks',
    parent: group,
    x: 22,
    y: 0,
    z: -64,
    worldX: SECOND_RUNWAY_X + 22,
    worldY: SECOND_RUNWAY_ELEV,
    worldZ: SECOND_RUNWAY_Z - 64,
    halfW: 13,
    height: 7.5,
    halfD: 8,
    maxHp: 75,
    intactGroup: barracks,
  });

  // 2 Outpost Fuel Silos
  for (let i = 0; i < 2; i++) {
    const sx = 54 + i * 14;
    const sz = -62;
    const silo = new THREE.Group();
    silo.position.set(sx, 0, sz);
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 10, 14), siloMat);
    cyl.position.y = 5;
    cyl.castShadow = true;
    silo.add(cyl);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(4.7, 4.7, 1.2, 14), redBandMat);
    band.position.y = 7.4;
    silo.add(band);
    group.add(silo);
    reg.register({
      name: `Outpost Fuel Silo ${i + 1}`,
      parent: group,
      x: sx,
      y: 0,
      z: sz,
      worldX: SECOND_RUNWAY_X + sx,
      worldY: SECOND_RUNWAY_ELEV,
      worldZ: SECOND_RUNWAY_Z + sz,
      halfW: 5.5,
      height: 11,
      halfD: 5.5,
      maxHp: 45,
      isFuel: true,
      intactGroup: silo,
    });
  }

  // Outpost High-Altitude Radar Dome
  const domeGrp = new THREE.Group();
  domeGrp.position.set(-108, 0, -56);
  const dBase = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5.0, 8.5, 10), doorMat);
  dBase.position.y = 4.25;
  domeGrp.add(dBase);
  const dSphere = new THREE.Mesh(new THREE.SphereGeometry(5.2, 12, 10), siloMat);
  dSphere.position.y = 11.2;
  domeGrp.add(dSphere);
  group.add(domeGrp);
  reg.register({
    name: 'Outpost Radar Dome',
    parent: group,
    x: -108,
    y: 0,
    z: -56,
    worldX: SECOND_RUNWAY_X - 108,
    worldY: SECOND_RUNWAY_ELEV,
    worldZ: SECOND_RUNWAY_Z - 56,
    halfW: 6,
    height: 16.5,
    halfD: 6,
    maxHp: 70,
    intactGroup: domeGrp,
  });

  // Elevated Mountain Outpost Radio Beacon Tower (destructible!)
  const mast = new THREE.Group();
  mast.position.set(-12, 0, -60);
  const lattice = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 1.4, 22, 6),
    new THREE.MeshStandardMaterial({ color: 0xdce4ee, roughness: 0.5, metalness: 0.45 }),
  );
  lattice.position.y = 11;
  mast.add(lattice);

  const outpostBeacon = new THREE.Group();
  outpostBeacon.position.y = 22.4;
  const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.48, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
  b1.position.x = 0.85;
  const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.48, 10, 8), new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
  b2.position.x = -0.85;
  outpostBeacon.add(b1, b2);
  mast.add(outpostBeacon);
  group.add(mast);
  reg.register({
    name: 'Outpost Radio Tower',
    parent: group,
    x: -12,
    y: 0,
    z: -60,
    worldX: SECOND_RUNWAY_X - 12,
    worldY: SECOND_RUNWAY_ELEV,
    worldZ: SECOND_RUNWAY_Z - 60,
    halfW: 3.5,
    height: 23,
    halfD: 3.5,
    maxHp: 50,
    intactGroup: mast,
  });

  return { group, outpostBeacon };
}

interface DestructibleVegRecord {
  x: number;
  y: number;
  z: number;
  intact: boolean;
  matrix: THREE.Matrix4;
}

interface VegetationHandles {
  group: THREE.Group;
  applyBlast: (
    pos: THREE.Vector3,
    radius: number,
    isRocket: boolean,
  ) => { destroyedTreePositions: THREE.Vector3[]; destroyedTrees: number; destroyedBushes: number; destroyedRocks: number };
  resetAll: () => void;
  getDestroyedTreeCount: () => number;
}

function createForestAndRocks(buildings: DestructibleBuilding[]): VegetationHandles {
  const natureGroup = new THREE.Group();
  const rand = createSeededRandom(1337);
  const dummy = new THREE.Object3D();

  const isNearBuilding = (x: number, z: number, pad: number): boolean => {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (Math.abs(x - b.x) < b.halfW + pad && Math.abs(z - b.z) < b.halfD + pad) {
        return true;
      }
    }
    return false;
  };

  // --- 1. DENSE MULTI-TIER ALPINE SPRUCE & PINE FOREST (~3,400 trees framing wildlife clearings!) ---
  const targetPines = 3400;
  const pineRecords: DestructibleVegRecord[] = [];
  const pineTints: number[] = [];

  let attempts = 0;
  while (pineRecords.length < targetPines && attempts < 28000) {
    attempts++;
    // Concentrate rich woodland belts closer to the valley & foothills with organic clustered groves
    const spread = rand() < 0.62 ? 2750 : 4450;
    const x = (rand() - 0.5) * spread;
    const z = (rand() - 0.5) * spread;

    if (isOnRunway(x, z) || isOnApron(x, z) || isOnSecondPlateau(x, z)) continue;
    if (Math.abs(x) < 130 && Math.abs(z) < 415) continue;
    if (Math.abs(x - SECOND_RUNWAY_X) < 385 && Math.abs(z - SECOND_RUNWAY_Z) < 150) continue;
    if (isOverLake(x, z)) continue;
    if (isInAlpineClearing(x, z, 2)) continue;
    if (isNearBuilding(x, z, 10)) continue;

    // Natural forest clustering modulation so trees form lush alpine woodland pockets
    const cluster = 0.5 + 0.5 * Math.sin(x * 0.0068 + Math.cos(z * 0.0054) * 1.4) * Math.cos(z * 0.0062);
    if (rand() > 0.34 + cluster * 0.66) continue;

    const y = groundHeightAt(x, z);
    if (y < LAKE_LEVEL + 4.5 || y > 146) continue;

    const s = 0.72 + rand() * 0.78;
    const tint = rand();
    dummy.position.set(x, y - 0.45, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(s, s * (0.88 + tint * 0.36), s);
    dummy.updateMatrix();

    pineRecords.push({ x, y, z, intact: true, matrix: dummy.matrix.clone() });
    pineTints.push(tint);
  }

  const pineCount = pineRecords.length;
  const pineTrunkGeo = new THREE.CylinderGeometry(0.42, 0.76, 4.8, 6);
  pineTrunkGeo.translate(0, 2.4, 0);
  const pineTrunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3e2a, roughness: 0.92, metalness: 0.0 });

  const tier1Geo = new THREE.ConeGeometry(4.1, 9.2, 7);
  tier1Geo.translate(0, 7.8, 0);
  const tier2Geo = new THREE.ConeGeometry(3.05, 7.8, 7);
  tier2Geo.translate(0, 12.6, 0);
  const tier3Geo = new THREE.ConeGeometry(1.9, 5.6, 7);
  tier3Geo.translate(0, 16.4, 0);

  const foliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0.02,
    flatShading: true,
  });

  const pineTrunks = new THREE.InstancedMesh(pineTrunkGeo, pineTrunkMat, pineCount);
  const pineCanopy1 = new THREE.InstancedMesh(tier1Geo, foliageMat, pineCount);
  const pineCanopy2 = new THREE.InstancedMesh(tier2Geo, foliageMat, pineCount);
  const pineCanopy3 = new THREE.InstancedMesh(tier3Geo, foliageMat, pineCount);

  const deepPine = new THREE.Color(0x183c26);
  const spruceBlue = new THREE.Color(0x214f3d);
  const midPine = new THREE.Color(0x2d6138);
  const sunlitPine = new THREE.Color(0x457c42);
  const tempColor = new THREE.Color();

  for (let i = 0; i < pineCount; i++) {
    const rec = pineRecords[i];
    const tint = pineTints[i];
    pineTrunks.setMatrixAt(i, rec.matrix);
    pineCanopy1.setMatrixAt(i, rec.matrix);
    pineCanopy2.setMatrixAt(i, rec.matrix);
    pineCanopy3.setMatrixAt(i, rec.matrix);

    if (tint < 0.33) {
      tempColor.copy(deepPine).lerp(spruceBlue, tint * 3);
    } else if (tint < 0.66) {
      tempColor.copy(spruceBlue).lerp(midPine, (tint - 0.33) * 3);
    } else {
      tempColor.copy(midPine).lerp(sunlitPine, (tint - 0.66) * 3);
    }
    pineCanopy1.setColorAt(i, tempColor);
    pineCanopy2.setColorAt(i, tempColor.clone().offsetHSL(0, 0, 0.035));
    pineCanopy3.setColorAt(i, tempColor.clone().offsetHSL(0, 0, 0.07));
  }

  for (const m of [pineTrunks, pineCanopy1, pineCanopy2, pineCanopy3]) {
    m.frustumCulled = false;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    natureGroup.add(m);
  }

  // --- 2. DENSE BROADLEAF DECIDUOUS TREES (Oaks, Birches & Autumn Maples — ~1,250 trees in valley & lakeside) ---
  const targetDeciduous = 1250;
  const decRecords: DestructibleVegRecord[] = [];
  const decTints: number[] = [];

  let dTries = 0;
  while (decRecords.length < targetDeciduous && dTries < 16000) {
    dTries++;
    const x = (rand() - 0.5) * 2900;
    const z = (rand() - 0.5) * 2900;

    if (isOnRunway(x, z) || isOnApron(x, z) || isOnSecondPlateau(x, z)) continue;
    if (Math.abs(x) < 126 && Math.abs(z) < 405) continue;
    if (isOverLake(x, z)) continue;
    if (isInAlpineClearing(x, z, 1)) continue;
    if (isNearBuilding(x, z, 8.5)) continue;

    const y = groundHeightAt(x, z);
    if (y < LAKE_LEVEL + 2.8 || y > 64) continue;

    const s = 0.8 + rand() * 0.66;
    const tint = rand();
    dummy.position.set(x, y - 0.35, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(s, s * (0.88 + rand() * 0.28), s);
    dummy.updateMatrix();

    decRecords.push({ x, y, z, intact: true, matrix: dummy.matrix.clone() });
    decTints.push(tint);
  }

  const decCount = decRecords.length;
  const decTrunkGeo = new THREE.CylinderGeometry(0.35, 0.62, 5.2, 6);
  decTrunkGeo.translate(0, 2.6, 0);
  const decTrunkMat = new THREE.MeshStandardMaterial({ color: 0x6f533c, roughness: 0.9, metalness: 0.0 });

  const crownLowGeo = new THREE.DodecahedronGeometry(4.2, 1);
  crownLowGeo.scale(1.12, 0.82, 1.08);
  crownLowGeo.translate(0.35, 7.6, 0.2);

  const crownHighGeo = new THREE.DodecahedronGeometry(3.2, 1);
  crownHighGeo.scale(1.05, 0.88, 1.0);
  crownHighGeo.translate(-0.7, 10.6, -0.5);

  const decTrunks = new THREE.InstancedMesh(decTrunkGeo, decTrunkMat, decCount);
  const decCrown1 = new THREE.InstancedMesh(crownLowGeo, foliageMat, decCount);
  const decCrown2 = new THREE.InstancedMesh(crownHighGeo, foliageMat, decCount);

  const lushOak = new THREE.Color(0x467e36);
  const brightBirch = new THREE.Color(0x699b3d);
  const oliveLeaf = new THREE.Color(0x6c8738);
  const autumnGold = new THREE.Color(0xc98a2c);
  const autumnRust = new THREE.Color(0xb85828);

  for (let i = 0; i < decCount; i++) {
    const rec = decRecords[i];
    const t = decTints[i];
    decTrunks.setMatrixAt(i, rec.matrix);
    decCrown1.setMatrixAt(i, rec.matrix);
    decCrown2.setMatrixAt(i, rec.matrix);

    if (t < 0.45) {
      tempColor.copy(lushOak).lerp(brightBirch, t / 0.45);
    } else if (t < 0.76) {
      tempColor.copy(brightBirch).lerp(oliveLeaf, (t - 0.45) / 0.31);
    } else if (t < 0.91) {
      tempColor.copy(autumnGold);
    } else {
      tempColor.copy(autumnRust);
    }
    decCrown1.setColorAt(i, tempColor);
    decCrown2.setColorAt(i, tempColor.clone().offsetHSL(0.01, 0.02, 0.055));
  }

  for (const m of [decTrunks, decCrown1, decCrown2]) {
    m.frustumCulled = false;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    natureGroup.add(m);
  }

  // --- 3. LUSH ALPINE SHRUBS, UNDERBRUSH & CLEARING-EDGE BUSHES (~1,900 clusters) ---
  const targetBushes = 1900;
  const bushRecords: DestructibleVegRecord[] = [];
  const bushGeo = new THREE.DodecahedronGeometry(2.1, 1);
  bushGeo.scale(1.25, 0.68, 1.18);
  bushGeo.translate(0, 1.0, 0);
  const bushes = new THREE.InstancedMesh(bushGeo, foliageMat, targetBushes);

  const bushGreen = new THREE.Color(0x376632);
  const bushSage = new THREE.Color(0x527f3b);
  const bushHeather = new THREE.Color(0x6e8544);

  let bTries = 0;
  while (bushRecords.length < targetBushes && bTries < 18000) {
    bTries++;
    const x = (rand() - 0.5) * 3300;
    const z = (rand() - 0.5) * 3300;
    if (isOnRunway(x, z) || isOnApron(x, z) || isOnSecondPlateau(x, z)) continue;
    if (Math.abs(x) < 120 && Math.abs(z) < 402) continue;
    if (isOverLake(x, z)) continue;
    // Allow bushes right along the outer rim of clearings, keep inner meadow grass clear for grazing
    if (isInAlpineClearing(x, z, -12)) continue;
    if (isNearBuilding(x, z, 5)) continue;

    const y = groundHeightAt(x, z);
    if (y < LAKE_LEVEL + 2.0 || y > 102) continue;

    const s = 0.65 + rand() * 1.15;
    dummy.position.set(x, y - 0.2, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(s * (0.9 + rand() * 0.35), s * (0.75 + rand() * 0.4), s);
    dummy.updateMatrix();

    const idx = bushRecords.length;
    bushRecords.push({ x, y, z, intact: true, matrix: dummy.matrix.clone() });
    bushes.setMatrixAt(idx, dummy.matrix);

    const t = rand();
    tempColor.copy(t < 0.5 ? bushGreen : bushSage).lerp(bushHeather, rand() * 0.55);
    bushes.setColorAt(idx, tempColor);
  }
  bushes.count = bushRecords.length;
  bushes.frustumCulled = false;
  bushes.instanceMatrix.needsUpdate = true;
  if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
  natureGroup.add(bushes);

  // --- 4. FACETED ALPINE GRANITE BOULDERS (~240 rocks, shatterable by rockets!) ---
  const rockCount = 240;
  const rockRecords: DestructibleVegRecord[] = [];
  const rockGeo = new THREE.DodecahedronGeometry(3.2, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.05,
    flatShading: true,
  });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  const graniteBase = new THREE.Color(0x6e757e);
  const graniteWarm = new THREE.Color(0x827d73);

  let rTries = 0;
  while (rockRecords.length < rockCount && rTries < 2600) {
    rTries++;
    const x = (rand() - 0.5) * 4200;
    const z = (rand() - 0.5) * 4200;
    if (Math.abs(x) < 155 && Math.abs(z) < 435) continue;
    if (Math.abs(x - SECOND_RUNWAY_X) < 400 && Math.abs(z - SECOND_RUNWAY_Z) < 165) continue;
    if (isNearBuilding(x, z, 10)) continue;
    const y = groundHeightAt(x, z);
    if (y < LAKE_LEVEL + 1 || y > 220) continue;

    const sx = 0.8 + rand() * 2.4;
    const sy = 0.55 + rand() * 1.4;
    const sz = 0.8 + rand() * 2.2;
    dummy.position.set(x, y + sy * 0.4, z);
    dummy.rotation.set(rand() * 0.5, rand() * Math.PI * 2, rand() * 0.5);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();

    const idx = rockRecords.length;
    rockRecords.push({ x, y, z, intact: true, matrix: dummy.matrix.clone() });
    rocks.setMatrixAt(idx, dummy.matrix);
    rocks.setColorAt(idx, graniteBase.clone().lerp(graniteWarm, rand()));
  }
  rocks.count = rockRecords.length;
  rocks.frustumCulled = false;
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  natureGroup.add(rocks);

  let totalDestroyedTrees = 0;

  const applyBlast = (pos: THREE.Vector3, radius: number, isRocket: boolean) => {
    const rSq = radius * radius;
    const destroyedTreePositions: THREE.Vector3[] = [];
    let destroyedTrees = 0;
    let destroyedBushes = 0;
    let destroyedRocks = 0;

    let pineDirty = false;
    for (let i = 0; i < pineRecords.length; i++) {
      const rec = pineRecords[i];
      if (!rec.intact) continue;
      const dx = rec.x - pos.x;
      const dz = rec.z - pos.z;
      if (dx * dx + dz * dz <= rSq && Math.abs(rec.y - pos.y) <= radius + 16) {
        rec.intact = false;
        pineDirty = true;
        destroyedTrees++;
        totalDestroyedTrees++;
        if (destroyedTreePositions.length < 14) {
          destroyedTreePositions.push(new THREE.Vector3(rec.x, rec.y + 4, rec.z));
        }
        pineTrunks.setMatrixAt(i, _zeroMat);
        pineCanopy1.setMatrixAt(i, _zeroMat);
        pineCanopy2.setMatrixAt(i, _zeroMat);
        pineCanopy3.setMatrixAt(i, _zeroMat);
      }
    }
    if (pineDirty) {
      pineTrunks.instanceMatrix.needsUpdate = true;
      pineCanopy1.instanceMatrix.needsUpdate = true;
      pineCanopy2.instanceMatrix.needsUpdate = true;
      pineCanopy3.instanceMatrix.needsUpdate = true;
    }

    let decDirty = false;
    for (let i = 0; i < decRecords.length; i++) {
      const rec = decRecords[i];
      if (!rec.intact) continue;
      const dx = rec.x - pos.x;
      const dz = rec.z - pos.z;
      if (dx * dx + dz * dz <= rSq && Math.abs(rec.y - pos.y) <= radius + 14) {
        rec.intact = false;
        decDirty = true;
        destroyedTrees++;
        totalDestroyedTrees++;
        if (destroyedTreePositions.length < 14) {
          destroyedTreePositions.push(new THREE.Vector3(rec.x, rec.y + 4, rec.z));
        }
        decTrunks.setMatrixAt(i, _zeroMat);
        decCrown1.setMatrixAt(i, _zeroMat);
        decCrown2.setMatrixAt(i, _zeroMat);
      }
    }
    if (decDirty) {
      decTrunks.instanceMatrix.needsUpdate = true;
      decCrown1.instanceMatrix.needsUpdate = true;
      decCrown2.instanceMatrix.needsUpdate = true;
    }

    let bushDirty = false;
    for (let i = 0; i < bushRecords.length; i++) {
      const rec = bushRecords[i];
      if (!rec.intact) continue;
      const dx = rec.x - pos.x;
      const dz = rec.z - pos.z;
      if (dx * dx + dz * dz <= rSq && Math.abs(rec.y - pos.y) <= radius + 8) {
        rec.intact = false;
        bushDirty = true;
        destroyedBushes++;
        bushes.setMatrixAt(i, _zeroMat);
      }
    }
    if (bushDirty) {
      bushes.instanceMatrix.needsUpdate = true;
    }

    // Rockets can even shatter granite boulders in the inner blast core
    if (isRocket) {
      const rockRSq = (radius * 0.72) * (radius * 0.72);
      let rockDirty = false;
      for (let i = 0; i < rockRecords.length; i++) {
        const rec = rockRecords[i];
        if (!rec.intact) continue;
        const dx = rec.x - pos.x;
        const dz = rec.z - pos.z;
        if (dx * dx + dz * dz <= rockRSq && Math.abs(rec.y - pos.y) <= radius) {
          rec.intact = false;
          rockDirty = true;
          destroyedRocks++;
          rocks.setMatrixAt(i, _zeroMat);
        }
      }
      if (rockDirty) {
        rocks.instanceMatrix.needsUpdate = true;
      }
    }

    return { destroyedTreePositions, destroyedTrees, destroyedBushes, destroyedRocks };
  };

  const resetAll = () => {
    totalDestroyedTrees = 0;
    for (let i = 0; i < pineRecords.length; i++) {
      pineRecords[i].intact = true;
      pineTrunks.setMatrixAt(i, pineRecords[i].matrix);
      pineCanopy1.setMatrixAt(i, pineRecords[i].matrix);
      pineCanopy2.setMatrixAt(i, pineRecords[i].matrix);
      pineCanopy3.setMatrixAt(i, pineRecords[i].matrix);
    }
    pineTrunks.instanceMatrix.needsUpdate = true;
    pineCanopy1.instanceMatrix.needsUpdate = true;
    pineCanopy2.instanceMatrix.needsUpdate = true;
    pineCanopy3.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < decRecords.length; i++) {
      decRecords[i].intact = true;
      decTrunks.setMatrixAt(i, decRecords[i].matrix);
      decCrown1.setMatrixAt(i, decRecords[i].matrix);
      decCrown2.setMatrixAt(i, decRecords[i].matrix);
    }
    decTrunks.instanceMatrix.needsUpdate = true;
    decCrown1.instanceMatrix.needsUpdate = true;
    decCrown2.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < bushRecords.length; i++) {
      bushRecords[i].intact = true;
      bushes.setMatrixAt(i, bushRecords[i].matrix);
    }
    bushes.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < rockRecords.length; i++) {
      rockRecords[i].intact = true;
      rocks.setMatrixAt(i, rockRecords[i].matrix);
    }
    rocks.instanceMatrix.needsUpdate = true;
  };

  return {
    group: natureGroup,
    applyBlast,
    resetAll,
    getDestroyedTreeCount: () => totalDestroyedTrees,
  };
}

function createHighCirrusVeil(cirrusTex: THREE.CanvasTexture): THREE.Mesh {
  const cirrusGeo = new THREE.PlaneGeometry(5800, 5800);
  cirrusGeo.rotateX(Math.PI / 2);
  cirrusTex.wrapS = THREE.RepeatWrapping;
  cirrusTex.wrapT = THREE.RepeatWrapping;
  cirrusTex.repeat.set(3, 3);
  const cirrusMat = new THREE.MeshBasicMaterial({
    map: cirrusTex,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const cirrusLayer = new THREE.Mesh(cirrusGeo, cirrusMat);
  cirrusLayer.position.y = 890;
  cirrusLayer.renderOrder = 0;
  return cirrusLayer;
}

function createSkyRings(): RingVisual[] {
  // Scenic 12-ring valley & lake circuit starting off Runway 36 departure
  const waypoints: Array<[number, number, number]> = [
    [0, 62, -520],
    [40, 108, -900],
    [220, 145, -1180],
    [520, 155, -1080],
    [680, 118, -680],
    [630, 88, -220],
    [540, 110, 240],
    [340, 138, 650],
    [80, 130, 910],
    [-210, 114, 920],
    [-280, 86, 630],
    [0, 54, 410],
  ];

  const visuals: RingVisual[] = [];
  const mainTorusGeo = new THREE.TorusGeometry(22, 1.35, 12, 36);
  const haloTorusGeo = new THREE.TorusGeometry(25.5, 0.35, 8, 36);
  const pylonGeo = new THREE.OctahedronGeometry(2.1, 0);

  for (let i = 0; i < waypoints.length; i++) {
    const [x, y, z] = waypoints[i];
    const next = waypoints[(i + 1) % waypoints.length];
    const yawRad = Math.atan2(next[0] - x, next[2] - z);

    const ringGroup = new THREE.Group();
    ringGroup.position.set(x, y, z);
    ringGroup.rotation.y = yawRad;

    const torusMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.4,
    });

    const mainMesh = new THREE.Mesh(mainTorusGeo, torusMat);
    ringGroup.add(mainMesh);

    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.42,
    });
    const haloMesh = new THREE.Mesh(haloTorusGeo, haloMat);
    ringGroup.add(haloMesh);

    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const beacon = new THREE.Mesh(pylonGeo, torusMat);
      beacon.position.set(Math.cos(a) * 24.5, Math.sin(a) * 24.5, 0);
      ringGroup.add(beacon);
    }

    visuals.push({
      config: {
        id: i + 1,
        position: new THREE.Vector3(x, y, z),
        yawRad,
        radius: 24,
        cleared: false,
      },
      group: ringGroup,
      torusMat,
      haloMat,
      haloMesh,
    });
  }

  return visuals;
}

export function createWorld(maxAnisotropy: number, isSoftwareGl = false): WorldHandles {
  const group = new THREE.Group();
  const sunDirection = new THREE.Vector3(0.58, 0.52, -0.62).normalize();

  // Procedural PBR Texture Suite (Terrain, Asphalt, Corrugated Metal, Concrete, Timber, Roof Tiles)
  const pbr = createWorldPbrTextures(maxAnisotropy);

  // Physically Based Rayleigh + Mie + Ozone Atmospheric Scattering Sky Dome
  const atmosphere = createAtmosphericSky(sunDirection, HORIZON_FOG_COLOR, isSoftwareGl);
  const skyDome = atmosphere.mesh;
  group.add(skyDome);

  // Alpine Terrain with Procedural PBR Albedo, Normal & Roughness Maps
  const terrainMesh = createTerrainMesh(pbr);
  group.add(terrainMesh);

  // 6-Component Directional Gerstner Wave Alpine Lake
  const gerstnerWater = createGerstnerWater(sunDirection, HORIZON_FOG_COLOR, maxAnisotropy, isSoftwareGl);
  group.add(gerstnerWater.mesh);

  // Striped Main Runway (36/18) with Asphalt PBR Normal & Roughness Maps
  const runwayTex = createRunwayTexture(maxAnisotropy, '36', '18');
  const runwayMat = new THREE.MeshStandardMaterial({
    map: runwayTex,
    normalMap: pbr.asphalt.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: pbr.asphalt.roughnessMap,
    roughness: 1.0,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const runwayGeo = new THREE.PlaneGeometry(RUNWAY_WIDTH, RUNWAY_LENGTH);
  runwayGeo.rotateX(-Math.PI / 2);
  const runwayMesh = new THREE.Mesh(runwayGeo, runwayMat);
  runwayMesh.position.set(0, RUNWAY_SURFACE_Y, 0);
  runwayMesh.receiveShadow = true;
  group.add(runwayMesh);

  // Edge lights
  const edgeLights = createRunwayEdgeLights();
  group.add(edgeLights);

  // Destructible Building Registry
  const registry = createBuildingRegistry();

  // Airport buildings, rotating beacon & windsock (PBR corrugated metal & concrete)
  const {
    group: structuresGroup,
    windsockCone,
    beaconSpinner,
    glassMat: airportGlassMat,
  } = createAirportStructures(registry, pbr);
  group.add(structuresGroup);

  // Dynamic Optical ICAO 4-Light PAPI Approach Systems on all 4 runway ends (RWY 36, 18, 09, 27)
  const papiLights = createPapiLightSystem();
  group.add(papiLights.group);

  // Second Backcountry Mountain Airstrip (Runway 09/27 behind northern mountains)
  const secondRunwayTex = createRunwayTexture(maxAnisotropy, '09', '27');
  const { group: secondAirstripGroup, outpostBeacon } = createSecondMountainAirstrip(
    secondRunwayTex,
    registry,
    pbr,
  );
  group.add(secondAirstripGroup);

  // Expanded Alpine Lakeside Town, Industrial & Radar Depot, Farms, Pier & Sailboats (PBR timber, stucco, tile roofs)
  const { group: villageGroup, boats } = createLakesideVillageAndTargets(registry, pbr);
  group.add(villageGroup);

  // Upgraded High-Density Multi-Species Destructible Vegetation & Granite Boulders
  const vegetation = createForestAndRocks(registry.list);
  group.add(vegetation.group);

  // Grazing Alpine Wildlife Herds (Dairy Cows & Roe/Red Deer on sunlit valley clearings)
  const wildlife = createAlpineWildlife();
  group.add(wildlife.group);

  // 3D Raymarched Volumetric Cloud Deck + 20 Fly-Through Alpine Cumulus Volumes + High Cirrus Veil
  const volumetricClouds = createVolumetricCloudSystem(sunDirection, HORIZON_FOG_COLOR, isSoftwareGl);
  const cloudsGroup = volumetricClouds.group;
  const cirrusTex = createCirrusTexture();
  const cirrusLayer = createHighCirrusVeil(cirrusTex);
  const cirrusMat = cirrusLayer.material as THREE.MeshBasicMaterial;
  const cirrusDayColor = new THREE.Color(0xffffff);
  const cirrusNightColor = new THREE.Color(0x4c668f);
  cloudsGroup.add(cirrusLayer);
  group.add(cloudsGroup);

  // GPU-Wrapping 3D Rain Streaks & Storm Lightning Controller
  const weatherEffects = createWeatherEffects(isSoftwareGl);
  group.add(weatherEffects.group);

  // Glowing Sky Rings
  const rings = createSkyRings();
  for (const r of rings) {
    group.add(r.group);
  }

  const smokingRuins: THREE.Vector3[] = [];
  let destroyedBuildingCount = 0;

  const setObstacleDestroyed = (obstacleName: string | undefined, destroyed: boolean) => {
    if (!obstacleName) return;
    for (let i = 0; i < AIRPORT_OBSTACLES.length; i++) {
      if (AIRPORT_OBSTACLES[i].name === obstacleName) {
        AIRPORT_OBSTACLES[i].destroyed = destroyed;
      }
    }
  };

  const checkProjectileHitBuilding = (pos: THREE.Vector3, pad = 1.6): DestructibleBuilding | null => {
    const list = registry.list;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b.intact) continue;
      if (
        pos.x >= b.x - b.halfW - pad &&
        pos.x <= b.x + b.halfW + pad &&
        pos.z >= b.z - b.halfD - pad &&
        pos.z <= b.z + b.halfD + pad &&
        pos.y >= b.y - 1.5 &&
        pos.y <= b.y + b.height + pad
      ) {
        return b;
      }
    }
    return null;
  };

  const applyBlastDamage = (
    pos: THREE.Vector3,
    radius: number,
    damage: number,
    isRocket: boolean,
  ): WorldBlastResult => {
    const destroyedBuildings: DestroyedBuildingEvent[] = [];
    let hitBuilding = false;
    const list = registry.list;

    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b.intact) continue;

      // Distance from blast point to building's bounding box
      const clampedX = Math.max(b.x - b.halfW, Math.min(pos.x, b.x + b.halfW));
      const clampedY = Math.max(b.y, Math.min(pos.y, b.y + b.height));
      const clampedZ = Math.max(b.z - b.halfD, Math.min(pos.z, b.z + b.halfD));
      const dist = Math.hypot(pos.x - clampedX, pos.y - clampedY, pos.z - clampedZ);

      if (dist <= radius) {
        hitBuilding = true;
        const falloff = isRocket ? Math.max(0.55, 1 - dist / (radius * 1.15)) : 1;
        b.hp -= damage * falloff;
        if (b.hp <= 0) {
          b.intact = false;
          b.intactGroup.visible = false;
          if (b.rubbleGroup) {
            b.rubbleGroup.visible = true;
          }
          setObstacleDestroyed(b.obstacleName, true);
          destroyedBuildingCount++;
          if (!b.isWater) {
            smokingRuins.push(new THREE.Vector3(b.x, b.y + 1.4, b.z));
          }
          destroyedBuildings.push({
            name: b.name,
            pos: b.worldCenter.clone(),
            isFuel: b.isFuel,
            isWater: b.isWater,
            size: Math.max(b.halfW, b.halfD, b.height * 0.5),
          });
        }
      }
    }

    const veg = vegetation.applyBlast(pos, isRocket ? radius * 1.12 : radius, isRocket);

    return {
      destroyedBuildings,
      destroyedTreePositions: veg.destroyedTreePositions,
      destroyedTrees: veg.destroyedTrees,
      destroyedBushes: veg.destroyedBushes,
      destroyedRocks: veg.destroyedRocks,
      hitBuilding,
    };
  };

  const resetDestruction = () => {
    smokingRuins.length = 0;
    destroyedBuildingCount = 0;
    for (let i = 0; i < registry.list.length; i++) {
      const b = registry.list[i];
      b.intact = true;
      b.hp = b.maxHp;
      b.intactGroup.visible = true;
      if (b.rubbleGroup) {
        b.rubbleGroup.visible = false;
      }
      setObstacleDestroyed(b.obstacleName, false);
    }
    vegetation.resetAll();
  };

  const update = (
    elapsed: number,
    dt: number,
    cameraPos: THREE.Vector3,
    aircraftPos: THREE.Vector3,
    aircraftVel: THREE.Vector3,
    activeRingIndex: number,
    fogDensity: number,
    fogColor: THREE.Color,
    nightFactor: number,
    rainIntensity: number,
    cloudCoverage: number,
  ): WorldUpdateResult => {
    // 3D Falling Rain Streaks + Storm Sheet-Lightning Controller
    const weatherRes = weatherEffects.update(dt, elapsed, cameraPos, aircraftVel, rainIntensity, nightFactor);
    const overcast = THREE.MathUtils.clamp(
      rainIntensity * 0.72 + Math.max(0, cloudCoverage - 0.42) * 0.55,
      0,
      1,
    );

    // Physical Atmospheric Scattering Sky Dome (Day Sun / Night Moon + Stars / Storm Overcast & Lightning)
    atmosphere.update(cameraPos, elapsed, nightFactor, fogColor, overcast, weatherRes.lightningFlash);

    // 3D Raymarched Volumetric Clouds & high cirrus veil
    volumetricClouds.update(
      elapsed,
      cameraPos,
      nightFactor,
      fogColor,
      cloudCoverage,
      rainIntensity,
      weatherRes.lightningFlash,
    );
    cirrusLayer.visible = cloudCoverage > 0.04;
    if (cirrusLayer.visible) {
      cirrusTex.offset.x = (elapsed * 0.0032) % 1;
      cirrusTex.offset.y = (elapsed * 0.0014) % 1;
      cirrusLayer.position.x = cameraPos.x * 0.35;
      cirrusLayer.position.z = cameraPos.z * 0.35;
      const cirrusCov = THREE.MathUtils.clamp(cloudCoverage * 1.45, 0, 1);
      cirrusMat.opacity = THREE.MathUtils.lerp(0.48, 0.14, nightFactor) * cirrusCov * (1 - rainIntensity * 0.4);
      cirrusMat.color.copy(cirrusDayColor).lerp(cirrusNightColor, nightFactor);
    }

    // Warm golden airport Control Tower & Passenger Terminal interior window glow at night (or dark storms)
    airportGlassMat.emissiveIntensity = Math.max(nightFactor * 1.55, rainIntensity * 0.75);

    // Live Optical ICAO PAPI Glideslope Lights (White/Red transition by approach angle)
    const papiStatus = papiLights.update(aircraftPos, Math.max(nightFactor, rainIntensity * 0.65));

    // 6-Component Directional Gerstner Wave Alpine Lake (Day, Night & Stormy Choppiness)
    gerstnerWater.update(elapsed, fogDensity, fogColor, nightFactor, rainIntensity);

    // Grazing Alpine Cows & Deer on valley clearings
    wildlife.update(elapsed, dt);

    // Windsock & rotating airport beacons (windsock whips faster & straighter in rainstorms)
    const windSpeed = 1 + rainIntensity * 2.2;
    windsockCone.rotation.y = Math.sin(elapsed * 2.4 * windSpeed) * (0.16 + rainIntensity * 0.12) + 0.35;
    windsockCone.rotation.z = -0.12 + rainIntensity * 0.10 + Math.sin(elapsed * 4.1 * windSpeed) * 0.06;
    beaconSpinner.rotation.y = elapsed * 2.1;
    outpostBeacon.rotation.y = -elapsed * 2.4;

    // Synchronize sailboats with live Gerstner wave height & surface slope
    for (let i = 0; i < boats.length; i++) {
      const boat = boats[i];
      if (!boat.visible) continue;
      const wave = gerstnerWater.sampleWave(boat.position.x, boat.position.z, elapsed, rainIntensity);
      boat.position.y = wave.height + 0.12;
      boat.rotation.z = THREE.MathUtils.clamp(-wave.slopeX * 1.4, -0.30, 0.30);
      boat.rotation.x = THREE.MathUtils.clamp(wave.slopeZ * 1.4, -0.30, 0.30);
    }

    // Animate sky rings (slightly brighter emissive at night or in heavy storms for crisp Emissive Bloom)
    const ringBoost = 1.0 + Math.max(nightFactor * 0.75, rainIntensity * 0.45);
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      r.haloMesh.rotation.z = elapsed * (i === activeRingIndex ? 0.9 : 0.35);

      if (r.config.cleared) {
        r.torusMat.color.setHex(0x10b981);
        r.torusMat.emissive.setHex(0x059669);
        r.torusMat.emissiveIntensity = 0.45 * ringBoost;
        r.haloMat.color.setHex(0x34d399);
        r.haloMat.opacity = 0.22;
      } else if (i === activeRingIndex) {
        const pulse = (0.95 + Math.sin(elapsed * 4.5) * 0.35) * ringBoost;
        r.torusMat.color.setHex(0xfbbf24);
        r.torusMat.emissive.setHex(0xf59e0b);
        r.torusMat.emissiveIntensity = pulse;
        r.haloMat.color.setHex(0xfde68a);
        r.haloMat.opacity = 0.65;
        const s = 1 + Math.sin(elapsed * 3.2) * 0.035;
        r.group.scale.setScalar(s);
      } else {
        r.torusMat.color.setHex(0x38bdf8);
        r.torusMat.emissive.setHex(0x0284c7);
        r.torusMat.emissiveIntensity = 0.72 * ringBoost;
        r.haloMat.color.setHex(0x7dd3fc);
        r.haloMat.opacity = 0.36;
        r.group.scale.setScalar(1);
      }
    }

    return {
      papi: papiStatus,
      lightningFlash: weatherRes.lightningFlash,
      justStruckLightning: weatherRes.justStruckLightning,
    };
  };

  const dispose = () => {
    atmosphere.dispose();
    gerstnerWater.dispose();
    volumetricClouds.dispose();
    weatherEffects.dispose();
    wildlife.dispose();
    papiLights.dispose();
    pbr.dispose();
    runwayTex.dispose();
    secondRunwayTex.dispose();
    cirrusTex.dispose();
    registry.charredMat.dispose();
    registry.ashMat.dispose();
    registry.emberMat.dispose();
    group.traverse((obj) => {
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
    group,
    skyDome,
    rings,
    cloudsGroup,
    windsockCone,
    sunDirection,
    moonDirection: atmosphere.moonDirection,
    checkProjectileHitBuilding,
    applyBlastDamage,
    getSmokingRuins: () => smokingRuins,
    getDestructionStats: () => ({
      destroyedBuildings: destroyedBuildingCount,
      totalBuildings: registry.list.length,
      destroyedTrees: vegetation.getDestroyedTreeCount(),
    }),
    resetDestruction,
    sampleCloudImmersion: volumetricClouds.sampleCloudImmersion,
    update,
    dispose,
  };
}
