import * as THREE from 'three';
import { groundHeightAt, isOverLake, LAKE_LEVEL } from './terrain';

export interface AlpineClearing {
  name: string;
  x: number;
  z: number;
  radius: number;
  animalKind: 'cows' | 'deer' | 'mixed';
  count: number;
}

/**
 * Scenic sunlit alpine meadow clearings ("Lichtungen") ringed by dense forests,
 * positioned across the valley so pilots spot grazing cow & deer herds during takeoff,
 * valley sightseeing, lakeside flybys, and final approach.
 */
export const ALPINE_CLEARINGS: ReadonlyArray<AlpineClearing> = [
  // West meadow clearing right beside Runway 36 approach & departure (easy to spot!)
  { name: 'West Runway Meadow', x: -195, z: 45, radius: 74, animalKind: 'cows', count: 14 },
  // East sunlit clearing between main airport and Alpine Lake
  { name: 'Lakeside Pasture', x: 205, z: 35, radius: 68, animalKind: 'cows', count: 12 },
  // North valley farm clearing near North Meadow Farm
  { name: 'North Meadow Clearing', x: -115, z: -595, radius: 82, animalKind: 'mixed', count: 18 },
  // Southwest lush forest glade (deer sanctuary)
  { name: 'West Pine Glade', x: -345, z: -275, radius: 72, animalKind: 'deer', count: 16 },
  // South valley farm pasture
  { name: 'South Valley Pasture', x: -175, z: 455, radius: 76, animalKind: 'cows', count: 12 },
  // East hillside forest glade overlooking Alpine Lake
  { name: 'East Forest Clearing', x: 235, z: 410, radius: 74, animalKind: 'deer', count: 16 },
  // Northern foothills clearing along Sky Ring circuit
  { name: 'Highland Deer Glade', x: 270, z: -720, radius: 78, animalKind: 'deer', count: 14 },
];

/**
 * Returns true if (x, z) lies inside one of the open grassy wildlife clearings
 * so dense forests frame the perimeter without crowding the grazing herds.
 */
export function isInAlpineClearing(x: number, z: number, margin = 0): boolean {
  for (let i = 0; i < ALPINE_CLEARINGS.length; i++) {
    const c = ALPINE_CLEARINGS[i];
    const r = c.radius + margin;
    const dx = x - c.x;
    const dz = z - c.z;
    if (dx * dx + dz * dz < r * r) {
      return true;
    }
  }
  return false;
}

interface GrazingAnimal {
  root: THREE.Group;
  neckPivot: THREE.Group;
  tailPivot: THREE.Group | null;
  kind: 'cow' | 'deer';
  homeX: number;
  homeZ: number;
  maxWander: number;
  posX: number;
  posZ: number;
  heading: number;
  targetHeading: number;
  walkSpeed: number;
  phase: number;
  grazeFreq: number;
  stateTimer: number;
  isWalking: boolean;
}

export interface WildlifeSystem {
  group: THREE.Group;
  cowCount: number;
  deerCount: number;
  update: (elapsed: number, dt: number) => void;
  dispose: () => void;
}

function createSeededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates procedural spotted cow hide textures (Holstein Black-and-White & Alpine Brown-and-White).
 */
function createCowCoatTexture(variant: 'holstein' | 'simmental'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = variant === 'holstein' ? '#f4f2ec' : '#efe7d8';
  ctx.fillRect(0, 0, 256, 256);

  const rand = createSeededRandom(variant === 'holstein' ? 3011 : 6079);
  ctx.fillStyle = variant === 'holstein' ? '#1c1f26' : '#8c5328';
  const patchCount = variant === 'holstein' ? 14 : 11;
  for (let i = 0; i < patchCount; i++) {
    const cx = rand() * 256;
    const cy = rand() * 256;
    const rx = 20 + rand() * 44;
    const ry = 18 + rand() * 38;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rand() * Math.PI);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates a composite multi-part procedural Alpine Cow (torso, chest, 4 legs + hooves,
 * udder, articulated neck + head + muzzle + ears + horns, and swishing tail).
 * Grounded cleanly at y = 0 (bottom of hooves).
 */
function buildCowActor(
  coatMat: THREE.MeshStandardMaterial,
  darkMat: THREE.MeshStandardMaterial,
  muzzleMat: THREE.MeshStandardMaterial,
  hornMat: THREE.MeshStandardMaterial,
  sharedGeos: CowGeometries,
  scale: number,
): { root: THREE.Group; neckPivot: THREE.Group; tailPivot: THREE.Group } {
  const root = new THREE.Group();
  root.scale.setScalar(scale);

  // Primary barrel torso & chest
  const body = new THREE.Mesh(sharedGeos.body, coatMat);
  body.position.set(0, 1.24, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  root.add(body);

  const chest = new THREE.Mesh(sharedGeos.chest, coatMat);
  chest.position.set(0, 1.2, -0.78);
  root.add(chest);

  const rump = new THREE.Mesh(sharedGeos.rump, coatMat);
  rump.position.set(0, 1.22, 0.78);
  root.add(rump);

  // Pinkish-cream udder beneath rear belly
  const udder = new THREE.Mesh(sharedGeos.udder, muzzleMat);
  udder.position.set(0, 0.82, 0.42);
  root.add(udder);

  // 4 sturdy legs with dark hooves grounded flush at y = 0
  const legPositions: Array<[number, number]> = [
    [-0.36, -0.66],
    [0.36, -0.66],
    [-0.36, 0.64],
    [0.36, 0.64],
  ];
  for (const [lx, lz] of legPositions) {
    const leg = new THREE.Mesh(sharedGeos.leg, coatMat);
    leg.position.set(lx, 0.52, lz);
    root.add(leg);

    const hoof = new THREE.Mesh(sharedGeos.hoof, darkMat);
    hoof.position.set(lx, 0.08, lz);
    root.add(hoof);
  }

  // Articulated Neck + Head pivot (pitches down to graze grass & lifts up to scan horizon)
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 1.38, -0.92);

  const neck = new THREE.Mesh(sharedGeos.neck, coatMat);
  neck.position.set(0, 0.1, -0.25);
  neck.rotation.x = 0.42;
  neckPivot.add(neck);

  const head = new THREE.Mesh(sharedGeos.head, coatMat);
  head.position.set(0, 0.14, -0.64);
  neckPivot.add(head);

  const muzzle = new THREE.Mesh(sharedGeos.muzzle, muzzleMat);
  muzzle.position.set(0, 0.04, -0.92);
  neckPivot.add(muzzle);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(sharedGeos.ear, darkMat);
    ear.position.set(side * 0.28, 0.26, -0.56);
    ear.rotation.z = side * 0.45;
    neckPivot.add(ear);

    const horn = new THREE.Mesh(sharedGeos.horn, hornMat);
    horn.position.set(side * 0.18, 0.36, -0.54);
    horn.rotation.z = -side * 0.52;
    horn.rotation.x = -0.25;
    neckPivot.add(horn);
  }
  root.add(neckPivot);

  // Articulated swishing tail
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 1.38, 1.04);
  const tailShaft = new THREE.Mesh(sharedGeos.tail, darkMat);
  tailShaft.position.set(0, -0.34, 0.06);
  tailShaft.rotation.x = 0.16;
  tailPivot.add(tailShaft);
  root.add(tailPivot);

  return { root, neckPivot, tailPivot };
}

/**
 * Creates a composite multi-part procedural Alpine Deer / Stag (slender body, pale rump patch,
 * 4 graceful legs, articulated neck + head + ears, and optional branched antlers for stags).
 * Grounded flush at y = 0.
 */
function buildDeerActor(
  coatMat: THREE.MeshStandardMaterial,
  creamMat: THREE.MeshStandardMaterial,
  darkMat: THREE.MeshStandardMaterial,
  antlerMat: THREE.MeshStandardMaterial,
  sharedGeos: DeerGeometries,
  isStag: boolean,
  scale: number,
): { root: THREE.Group; neckPivot: THREE.Group } {
  const root = new THREE.Group();
  root.scale.setScalar(scale);

  // Slender torso + white-cream alpine rump mirror patch
  const body = new THREE.Mesh(sharedGeos.body, coatMat);
  body.position.set(0, 1.06, 0);
  body.castShadow = true;
  root.add(body);

  const belly = new THREE.Mesh(sharedGeos.belly, creamMat);
  belly.position.set(0, 0.88, 0.02);
  root.add(belly);

  const rumpPatch = new THREE.Mesh(sharedGeos.rumpPatch, creamMat);
  rumpPatch.position.set(0, 1.08, 0.68);
  root.add(rumpPatch);

  // 4 slender legs grounded at y = 0
  const legPositions: Array<[number, number]> = [
    [-0.2, -0.48],
    [0.2, -0.48],
    [-0.2, 0.48],
    [0.2, 0.48],
  ];
  for (const [lx, lz] of legPositions) {
    const leg = new THREE.Mesh(sharedGeos.leg, coatMat);
    leg.position.set(lx, 0.48, lz);
    root.add(leg);

    const hoof = new THREE.Mesh(sharedGeos.hoof, darkMat);
    hoof.position.set(lx, 0.06, lz);
    root.add(hoof);
  }

  // Articulated graceful neck + head + large alert ears (+ branched antlers on stags)
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 1.18, -0.56);

  const neck = new THREE.Mesh(sharedGeos.neck, coatMat);
  neck.position.set(0, 0.34, -0.14);
  neck.rotation.x = 0.28;
  neckPivot.add(neck);

  const head = new THREE.Mesh(sharedGeos.head, coatMat);
  head.position.set(0, 0.66, -0.34);
  neckPivot.add(head);

  const nose = new THREE.Mesh(sharedGeos.nose, darkMat);
  nose.position.set(0, 0.62, -0.56);
  neckPivot.add(nose);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(sharedGeos.ear, coatMat);
    ear.position.set(side * 0.14, 0.82, -0.24);
    ear.rotation.z = -side * 0.36;
    ear.rotation.x = -0.2;
    neckPivot.add(ear);

    if (isStag) {
      const mainBeam = new THREE.Mesh(sharedGeos.antlerMain, antlerMat);
      mainBeam.position.set(side * 0.14, 1.04, -0.22);
      mainBeam.rotation.z = -side * 0.42;
      mainBeam.rotation.x = -0.18;
      neckPivot.add(mainBeam);

      const tine = new THREE.Mesh(sharedGeos.antlerTine, antlerMat);
      tine.position.set(side * 0.26, 1.14, -0.30);
      tine.rotation.z = -side * 0.15;
      tine.rotation.x = 0.45;
      neckPivot.add(tine);
    }
  }
  root.add(neckPivot);

  return { root, neckPivot };
}

interface CowGeometries {
  body: THREE.BufferGeometry;
  chest: THREE.BufferGeometry;
  rump: THREE.BufferGeometry;
  udder: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
  hoof: THREE.BufferGeometry;
  neck: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  muzzle: THREE.BufferGeometry;
  ear: THREE.BufferGeometry;
  horn: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
}

interface DeerGeometries {
  body: THREE.BufferGeometry;
  belly: THREE.BufferGeometry;
  rumpPatch: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
  hoof: THREE.BufferGeometry;
  neck: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  nose: THREE.BufferGeometry;
  ear: THREE.BufferGeometry;
  antlerMain: THREE.BufferGeometry;
  antlerTine: THREE.BufferGeometry;
}

export function createAlpineWildlife(): WildlifeSystem {
  const group = new THREE.Group();
  const rand = createSeededRandom(9421);

  // Shared procedural textures & PBR materials
  const holsteinTex = createCowCoatTexture('holstein');
  const simmentalTex = createCowCoatTexture('simmental');

  const holsteinMat = new THREE.MeshStandardMaterial({
    map: holsteinTex,
    roughness: 0.88,
    metalness: 0.02,
  });
  const simmentalMat = new THREE.MeshStandardMaterial({
    map: simmentalTex,
    roughness: 0.88,
    metalness: 0.02,
  });
  const brownCowMat = new THREE.MeshStandardMaterial({
    color: 0x6b4226,
    roughness: 0.9,
    metalness: 0.02,
  });
  const darkHoofMat = new THREE.MeshStandardMaterial({
    color: 0x22201e,
    roughness: 0.82,
    metalness: 0.06,
  });
  const muzzleMat = new THREE.MeshStandardMaterial({
    color: 0xe6b8ad,
    roughness: 0.78,
    metalness: 0.02,
  });
  const hornMat = new THREE.MeshStandardMaterial({
    color: 0xd8cdb8,
    roughness: 0.58,
    metalness: 0.05,
  });

  const deerRedMat = new THREE.MeshStandardMaterial({
    color: 0x9c6236,
    roughness: 0.88,
    metalness: 0.02,
  });
  const deerFawnMat = new THREE.MeshStandardMaterial({
    color: 0xb67d48,
    roughness: 0.88,
    metalness: 0.02,
  });
  const deerCreamMat = new THREE.MeshStandardMaterial({
    color: 0xeae0ce,
    roughness: 0.9,
    metalness: 0.01,
  });
  const antlerMat = new THREE.MeshStandardMaterial({
    color: 0xcabaa0,
    roughness: 0.65,
    metalness: 0.04,
  });

  // Shared animal geometries (low draw overhead, reused cleanly across all herd members)
  const cowGeos: CowGeometries = {
    body: new THREE.BoxGeometry(1.06, 0.92, 1.82),
    chest: new THREE.SphereGeometry(0.52, 8, 7),
    rump: new THREE.SphereGeometry(0.50, 8, 7),
    udder: new THREE.SphereGeometry(0.24, 7, 6),
    leg: new THREE.CylinderGeometry(0.11, 0.085, 0.92, 6),
    hoof: new THREE.CylinderGeometry(0.095, 0.11, 0.16, 6),
    neck: new THREE.BoxGeometry(0.52, 0.54, 0.56),
    head: new THREE.BoxGeometry(0.46, 0.44, 0.56),
    muzzle: new THREE.BoxGeometry(0.36, 0.26, 0.24),
    ear: new THREE.BoxGeometry(0.24, 0.09, 0.14),
    horn: new THREE.ConeGeometry(0.045, 0.26, 5),
    tail: new THREE.CylinderGeometry(0.035, 0.055, 0.72, 5),
  };

  const deerGeos: DeerGeometries = {
    body: new THREE.BoxGeometry(0.56, 0.58, 1.32),
    belly: new THREE.BoxGeometry(0.46, 0.22, 1.05),
    rumpPatch: new THREE.SphereGeometry(0.24, 7, 6),
    leg: new THREE.CylinderGeometry(0.062, 0.045, 0.92, 5),
    hoof: new THREE.CylinderGeometry(0.052, 0.062, 0.12, 5),
    neck: new THREE.CylinderGeometry(0.14, 0.20, 0.72, 6),
    head: new THREE.BoxGeometry(0.24, 0.24, 0.42),
    nose: new THREE.BoxGeometry(0.14, 0.12, 0.14),
    ear: new THREE.BoxGeometry(0.07, 0.26, 0.12),
    antlerMain: new THREE.CylinderGeometry(0.02, 0.032, 0.52, 5),
    antlerTine: new THREE.CylinderGeometry(0.014, 0.022, 0.30, 5),
  };

  const animals: GrazingAnimal[] = [];
  let cowCount = 0;
  let deerCount = 0;

  // Populate each alpine clearing with herds of grazing cows and/or deer
  for (let cIdx = 0; cIdx < ALPINE_CLEARINGS.length; cIdx++) {
    const clearing = ALPINE_CLEARINGS[cIdx];

    for (let i = 0; i < clearing.count; i++) {
      // Cluster loosely in natural herd sub-groups inside the clearing
      const angle = rand() * Math.PI * 2;
      const dist = Math.sqrt(rand()) * (clearing.radius * 0.78);
      const x = clearing.x + Math.cos(angle) * dist;
      const z = clearing.z + Math.sin(angle) * dist;
      if (isOverLake(x, z)) continue;
      const y = groundHeightAt(x, z);
      if (y < LAKE_LEVEL + 2.0) continue;

      const kind: 'cow' | 'deer' =
        clearing.animalKind === 'mixed'
          ? i < Math.floor(clearing.count * 0.55)
            ? 'cow'
            : 'deer'
          : clearing.animalKind === 'cows'
            ? 'cow'
            : 'deer';

      const heading = rand() * Math.PI * 2;

      if (kind === 'cow') {
        const coatPick = rand();
        const mat = coatPick < 0.52 ? holsteinMat : coatPick < 0.84 ? simmentalMat : brownCowMat;
        // Slightly scaled (~1.38x) so cows read clearly from both low passes and runway takeoff
        const scale = 1.25 + rand() * 0.32;
        const { root, neckPivot, tailPivot } = buildCowActor(
          mat,
          darkHoofMat,
          muzzleMat,
          hornMat,
          cowGeos,
          scale,
        );
        root.position.set(x, y - 0.05, z);
        root.rotation.y = heading;
        group.add(root);
        cowCount++;

        animals.push({
          root,
          neckPivot,
          tailPivot,
          kind: 'cow',
          homeX: clearing.x,
          homeZ: clearing.z,
          maxWander: clearing.radius * 0.82,
          posX: x,
          posZ: z,
          heading,
          targetHeading: heading,
          walkSpeed: 0.45 + rand() * 0.35,
          phase: rand() * Math.PI * 2,
          grazeFreq: 0.42 + rand() * 0.25,
          stateTimer: 3 + rand() * 8,
          isWalking: rand() < 0.25,
        });
      } else {
        const isStag = rand() < 0.38;
        const mat = rand() < 0.6 ? deerRedMat : deerFawnMat;
        const scale = (isStag ? 1.32 : 1.15) + rand() * 0.24;
        const { root, neckPivot } = buildDeerActor(
          mat,
          deerCreamMat,
          darkHoofMat,
          antlerMat,
          deerGeos,
          isStag,
          scale,
        );
        root.position.set(x, y - 0.05, z);
        root.rotation.y = heading;
        group.add(root);
        deerCount++;

        animals.push({
          root,
          neckPivot,
          tailPivot: null,
          kind: 'deer',
          homeX: clearing.x,
          homeZ: clearing.z,
          maxWander: clearing.radius * 0.84,
          posX: x,
          posZ: z,
          heading,
          targetHeading: heading,
          walkSpeed: 0.85 + rand() * 0.55,
          phase: rand() * Math.PI * 2,
          grazeFreq: 0.52 + rand() * 0.32,
          stateTimer: 2 + rand() * 7,
          isWalking: rand() < 0.32,
        });
      }
    }
  }

  // Add instanced meadow grass tufts & alpine wildflowers across all grazing clearings
  const tuftCount = 640;
  const tuftGeo = new THREE.ConeGeometry(0.65, 0.95, 5);
  tuftGeo.translate(0, 0.42, 0);
  const tuftMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.0,
    flatShading: true,
  });
  const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
  const dummy = new THREE.Object3D();
  const cMeadowGrass = new THREE.Color(0x5b8e3f);
  const cButtercup = new THREE.Color(0xdcb838);
  const cClover = new THREE.Color(0x7ca648);
  const cWildflower = new THREE.Color(0xd6d1e8);
  const tmpCol = new THREE.Color();

  let tIdx = 0;
  for (let i = 0; i < tuftCount; i++) {
    const cl = ALPINE_CLEARINGS[i % ALPINE_CLEARINGS.length];
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * cl.radius;
    const wx = cl.x + Math.cos(a) * r;
    const wz = cl.z + Math.sin(a) * r;
    if (isOverLake(wx, wz)) continue;
    const wy = groundHeightAt(wx, wz);
    if (wy < LAKE_LEVEL + 1.5) continue;

    const sx = 0.7 + rand() * 0.9;
    const sy = 0.5 + rand() * 0.75;
    dummy.position.set(wx, wy - 0.08, wz);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(sx, sy, sx);
    dummy.updateMatrix();
    tufts.setMatrixAt(tIdx, dummy.matrix);

    const p = rand();
    if (p < 0.62) tmpCol.copy(cMeadowGrass).lerp(cClover, rand());
    else if (p < 0.86) tmpCol.copy(cButtercup);
    else tmpCol.copy(cWildflower);
    tufts.setColorAt(tIdx, tmpCol);
    tIdx++;
  }
  tufts.count = tIdx;
  tufts.frustumCulled = false;
  tufts.instanceMatrix.needsUpdate = true;
  if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
  group.add(tufts);

  // Per-frame grazing, head-bobbing, tail-swishing & calm pasture wandering (zero GC)
  const update = (elapsed: number, dt: number) => {
    const stepDt = Math.min(0.05, dt);

    for (let i = 0; i < animals.length; i++) {
      const a = animals[i];
      a.stateTimer -= stepDt;

      if (a.stateTimer <= 0) {
        // Switch peacefully between grazing in place and taking a few slow steps to fresh grass
        a.isWalking = !a.isWalking;
        a.stateTimer = a.isWalking ? 2.5 + ((i * 1.7) % 4.5) : 5.5 + ((i * 2.3) % 8.0);
        if (a.isWalking) {
          const dxHome = a.homeX - a.posX;
          const dzHome = a.homeZ - a.posZ;
          const distHome = Math.hypot(dxHome, dzHome);
          if (distHome > a.maxWander * 0.85) {
            // Turn gently back toward clearing center
            a.targetHeading = Math.atan2(-dxHome, -dzHome);
          } else {
            a.targetHeading = a.heading + Math.sin(elapsed * 0.7 + i * 3.1) * 1.35;
          }
        }
      }

      if (a.isWalking) {
        // Smooth turn toward targetHeading
        let diff = a.targetHeading - a.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        a.heading += diff * Math.min(1, stepDt * 1.8);

        // Step forward along local -Z
        const nextX = a.posX - Math.sin(a.heading) * a.walkSpeed * stepDt;
        const nextZ = a.posZ - Math.cos(a.heading) * a.walkSpeed * stepDt;
        if (!isOverLake(nextX, nextZ)) {
          a.posX = nextX;
          a.posZ = nextZ;
          const gy = groundHeightAt(a.posX, a.posZ);
          a.root.position.set(a.posX, gy - 0.05, a.posZ);
        }
        a.root.rotation.y = a.heading;
        // Lift head attentively while walking
        const targetPitch = a.kind === 'cow' ? 0.06 : -0.05;
        a.neckPivot.rotation.x += (targetPitch - a.neckPivot.rotation.x) * Math.min(1, stepDt * 3.2);
      } else {
        // Grazing rhythm: dip head down to nibble alpine meadow grass, periodically glance up
        const cycle = Math.sin(elapsed * a.grazeFreq + a.phase);
        const nibble = Math.sin(elapsed * 3.4 + a.phase) * 0.06;
        const grazePitch =
          cycle > -0.35
            ? (a.kind === 'cow' ? -0.78 : -1.02) + nibble
            : a.kind === 'cow'
              ? 0.05
              : 0.08;
        a.neckPivot.rotation.x += (grazePitch - a.neckPivot.rotation.x) * Math.min(1, stepDt * 2.8);
      }

      // Gentle tail swish on dairy cows
      if (a.tailPivot) {
        a.tailPivot.rotation.z = Math.sin(elapsed * 2.2 + a.phase) * 0.24;
      }
    }
  };

  const dispose = () => {
    holsteinTex.dispose();
    simmentalTex.dispose();
    holsteinMat.dispose();
    simmentalMat.dispose();
    brownCowMat.dispose();
    darkHoofMat.dispose();
    muzzleMat.dispose();
    hornMat.dispose();
    deerRedMat.dispose();
    deerFawnMat.dispose();
    deerCreamMat.dispose();
    antlerMat.dispose();
    tuftGeo.dispose();
    tuftMat.dispose();
    Object.values(cowGeos).forEach((g) => g.dispose());
    Object.values(deerGeos).forEach((g) => g.dispose());
  };

  return { group, cowCount, deerCount, update, dispose };
}
