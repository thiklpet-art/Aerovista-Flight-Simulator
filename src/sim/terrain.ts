import * as THREE from 'three';
import type { RunwayEndId } from './types';

// Deterministic procedural terrain, lake basin, dual airport plateaus, surface normals, and obstacle bounds

export const WORLD_SIZE = 6600;
export const RUNWAY_LENGTH = 640;
export const RUNWAY_WIDTH = 30;
export const RUNWAY_SURFACE_Y = 0.06;
export const LAKE_LEVEL = -10;

// Main airport plateau bounds: flat ground at y = 0
const PLATEAU_HALF_X = 115;
const PLATEAU_HALF_Z = 380;
const PLATEAU_BLEND = 170;

// Second backcountry airstrip behind the northern mountains (Runway 09/27, East-West)
export const SECOND_RUNWAY_X = -1220;
export const SECOND_RUNWAY_Z = -1560;
export const SECOND_RUNWAY_ELEV = 42;
export const SECOND_RUNWAY_LENGTH = 560;
export const SECOND_RUNWAY_WIDTH = 28;
export const SECOND_RUNWAY_SURFACE_Y = SECOND_RUNWAY_ELEV + 0.06;

export interface RunwayEndPreset {
  id: RunwayEndId;
  label: string;
  shortLabel: string;
  airport: string;
  oppositeId: RunwayEndId;
  headingDeg: number;
  yawRad: number;
  thresholdX: number;
  thresholdZ: number;
  surfaceY: number;
  dirX: number;
  dirZ: number;
}

export const RUNWAY_END_PRESETS: Record<RunwayEndId, RunwayEndPreset> = {
  rwy36: {
    id: 'rwy36',
    label: 'RWY 36',
    shortLabel: '36',
    airport: 'Valley Airport',
    oppositeId: 'rwy18',
    headingDeg: 360,
    yawRad: 0,
    thresholdX: 0,
    thresholdZ: 245,
    surfaceY: RUNWAY_SURFACE_Y,
    dirX: 0,
    dirZ: -1,
  },
  rwy18: {
    id: 'rwy18',
    label: 'RWY 18',
    shortLabel: '18',
    airport: 'Valley Airport',
    oppositeId: 'rwy36',
    headingDeg: 180,
    yawRad: Math.PI,
    thresholdX: 0,
    thresholdZ: -245,
    surfaceY: RUNWAY_SURFACE_Y,
    dirX: 0,
    dirZ: 1,
  },
  rwy09: {
    id: 'rwy09',
    label: 'RWY 09',
    shortLabel: '09',
    airport: 'Mountain Outpost',
    oppositeId: 'rwy27',
    headingDeg: 90,
    yawRad: -Math.PI / 2,
    thresholdX: SECOND_RUNWAY_X - 225,
    thresholdZ: SECOND_RUNWAY_Z,
    surfaceY: SECOND_RUNWAY_SURFACE_Y,
    dirX: 1,
    dirZ: 0,
  },
  rwy27: {
    id: 'rwy27',
    label: 'RWY 27',
    shortLabel: '27',
    airport: 'Mountain Outpost',
    oppositeId: 'rwy09',
    headingDeg: 270,
    yawRad: Math.PI / 2,
    thresholdX: SECOND_RUNWAY_X + 225,
    thresholdZ: SECOND_RUNWAY_Z,
    surfaceY: SECOND_RUNWAY_SURFACE_Y,
    dirX: -1,
    dirZ: 0,
  },
};

const SECOND_PLATEAU_HALF_X = 340;
const SECOND_PLATEAU_HALF_Z = 105;
const SECOND_PLATEAU_BLEND = 210;

export interface StaticObstacleBox {
  name: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  destroyed?: boolean;
}

// Airport structures collision envelopes (used by 6-DOF crash physics)
export const AIRPORT_OBSTACLES: StaticObstacleBox[] = [
  // Main Airport Hangars & Tower
  { name: 'Main Hangar', minX: 65, maxX: 91, minY: 0, maxY: 13.5, minZ: 157, maxZ: 193, destroyed: false },
  { name: 'North Hangar', minX: 67, maxX: 89, minY: 0, maxY: 11.5, minZ: 42, maxZ: 70, destroyed: false },
  { name: 'Control Tower', minX: 66, maxX: 82, minY: 0, maxY: 31, minZ: 99, maxZ: 117, destroyed: false },
  // Mountain Outpost Hangar beside Runway 09/27
  {
    name: 'Mountain Outpost Hangar',
    minX: SECOND_RUNWAY_X - 75,
    maxX: SECOND_RUNWAY_X - 45,
    minY: SECOND_RUNWAY_ELEV,
    maxY: SECOND_RUNWAY_ELEV + 11,
    minZ: SECOND_RUNWAY_Z - 76,
    maxZ: SECOND_RUNWAY_Z - 52,
    destroyed: false,
  },
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Fast deterministic trigonometric fBM for crisp alpine ridges without external textures
function ridgeNoise(x: number, z: number): number {
  const n1 =
    Math.sin(x * 0.0022 + 0.4) * Math.cos(z * 0.0021 - 0.3) +
    0.55 * Math.sin((x * 0.7 + z * 0.7) * 0.0038 + 1.2);
  const n2 =
    Math.sin(x * 0.0063 - z * 0.0041 + 2.1) * 0.5 +
    Math.cos(x * 0.0049 + z * 0.0074 - 0.8) * 0.5;
  const n3 = Math.sin(x * 0.015 + 0.7) * Math.sin(z * 0.014 - 1.1);
  return n1 * 0.55 + n2 * 0.32 + n3 * 0.13;
}

export function isOnMainRunway(x: number, z: number): boolean {
  return Math.abs(x) <= RUNWAY_WIDTH * 0.5 + 2 && Math.abs(z) <= RUNWAY_LENGTH * 0.5 + 4;
}

export function isOnSecondRunway(x: number, z: number): boolean {
  return (
    Math.abs(x - SECOND_RUNWAY_X) <= SECOND_RUNWAY_LENGTH * 0.5 + 4 &&
    Math.abs(z - SECOND_RUNWAY_Z) <= SECOND_RUNWAY_WIDTH * 0.5 + 2
  );
}

export function isOnRunway(x: number, z: number): boolean {
  return isOnMainRunway(x, z) || isOnSecondRunway(x, z);
}

export function isOnApron(x: number, z: number): boolean {
  const mainApron = x >= 18 && x <= 98 && z >= 35 && z <= 225;
  const secondApron =
    x >= SECOND_RUNWAY_X - 95 &&
    x <= SECOND_RUNWAY_X + 20 &&
    z >= SECOND_RUNWAY_Z - 82 &&
    z <= SECOND_RUNWAY_Z - 14;
  return mainApron || secondApron;
}

export function isOnSecondPlateau(x: number, z: number): boolean {
  return (
    Math.abs(x - SECOND_RUNWAY_X) <= SECOND_PLATEAU_HALF_X &&
    Math.abs(z - SECOND_RUNWAY_Z) <= SECOND_PLATEAU_HALF_Z
  );
}

export function isOnAirportPlateau(x: number, z: number): boolean {
  const mainP = Math.abs(x) <= PLATEAU_HALF_X && Math.abs(z) <= PLATEAU_HALF_Z;
  return mainP || isOnSecondPlateau(x, z);
}

export function groundHeightAt(x: number, z: number): number {
  // Distance outside the main flat airport plateau rectangle
  const dx1 = Math.max(0, Math.abs(x) - PLATEAU_HALF_X);
  const dz1 = Math.max(0, Math.abs(z) - PLATEAU_HALF_Z);
  const dist1 = Math.hypot(dx1, dz1);
  if (dist1 <= 0.001) {
    return 0;
  }

  // Distance outside the second alpine airstrip plateau behind the mountains
  const dx2 = Math.max(0, Math.abs(x - SECOND_RUNWAY_X) - SECOND_PLATEAU_HALF_X);
  const dz2 = Math.max(0, Math.abs(z - SECOND_RUNWAY_Z) - SECOND_PLATEAU_HALF_Z);
  const dist2 = Math.hypot(dx2, dz2);
  if (dist2 <= 0.001) {
    return SECOND_RUNWAY_ELEV;
  }

  const plateauBlend = smoothstep(0, PLATEAU_BLEND, dist1);

  // Rolling valley hills
  const valleyBase =
    (Math.sin(x * 0.0031 + 0.5) * Math.cos(z * 0.0027 - 0.2) + 0.35) * 26 +
    Math.sin((x - z) * 0.0052) * 11;

  // Alpine lake basin centered around (620, -280)
  const lakeDx = (x - 620) / 340;
  const lakeDz = (z + 280) / 480;
  const lakeDist = Math.hypot(lakeDx, lakeDz);
  const lakeCarve = (1 - smoothstep(0.45, 1.05, lakeDist)) * 30;

  // Dramatic surrounding mountain ring separating main valley from backcountry runway
  const radialDist = Math.hypot(x * 0.95, z * 0.85);
  const mountainMask = smoothstep(760, 1850, radialDist);
  const ridge = Math.abs(ridgeNoise(x, z));
  const sharpPeak = Math.pow(Math.max(0, 1 - ridge * 0.82), 2.1);
  const mountainHeight =
    mountainMask * (115 + sharpPeak * 320 + Math.max(0, ridgeNoise(x * 1.4, z * 1.4)) * 95);

  // Keep a clear scenic approach corridor North (-Z) and South (+Z) of main runway
  const mainCorridor =
    1 - (1 - smoothstep(140, 480, Math.abs(x))) * (1 - smoothstep(1500, 2300, Math.abs(z)));
  // Keep clear East/West final approach lanes for Runway 09/27 behind the mountains
  const secondApproachMask =
    (1 - smoothstep(95, 270, Math.abs(z - SECOND_RUNWAY_Z))) *
    (1 - smoothstep(900, 1320, Math.abs(x - SECOND_RUNWAY_X)));
  const sculptedMountain = mountainHeight * (0.28 + 0.72 * mainCorridor) * (1 - secondApproachMask * 0.92);

  let rawHeight = (valleyBase + sculptedMountain - lakeCarve) * plateauBlend;

  // Gently grade the canyon floor in the Runway 09/27 approach corridor so final glides stay unobstructed
  if (secondApproachMask > 0.01) {
    const corridorFloor = Math.min(rawHeight, SECOND_RUNWAY_ELEV + 16);
    rawHeight = rawHeight * (1 - secondApproachMask * 0.85) + corridorFloor * (secondApproachMask * 0.85);
  }

  // Smoothly blend surrounding slopes into the backcountry mountain airstrip shelf
  if (dist2 < SECOND_PLATEAU_BLEND) {
    const t2 = smoothstep(0, SECOND_PLATEAU_BLEND, dist2);
    return SECOND_RUNWAY_ELEV * (1 - t2) + rawHeight * t2;
  }

  return rawHeight;
}

export function isOverLake(x: number, z: number): boolean {
  return !isOnAirportPlateau(x, z) && groundHeightAt(x, z) < LAKE_LEVEL - 0.15;
}

export function surfaceHeightAt(x: number, z: number): number {
  if (isOnMainRunway(x, z)) {
    return RUNWAY_SURFACE_Y;
  }
  if (isOnSecondRunway(x, z)) {
    return SECOND_RUNWAY_SURFACE_Y;
  }
  const h = groundHeightAt(x, z);
  return Math.max(h, LAKE_LEVEL);
}

export function terrainNormalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  if (isOnRunway(x, z) || isOverLake(x, z)) {
    return out.set(0, 1, 0);
  }
  const eps = 2.0;
  const hL = groundHeightAt(x - eps, z);
  const hR = groundHeightAt(x + eps, z);
  const hD = groundHeightAt(x, z - eps);
  const hU = groundHeightAt(x, z + eps);
  return out.set(hL - hR, 2 * eps, hD - hU).normalize();
}
