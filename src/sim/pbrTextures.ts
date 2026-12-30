import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  metalnessMap?: THREE.DataTexture;
}

export interface WorldPbrTextures {
  terrain: PbrTextureSet;
  asphalt: PbrTextureSet;
  corrugatedMetal: PbrTextureSet;
  concrete: PbrTextureSet;
  timber: PbrTextureSet;
  roofTiles: PbrTextureSet;
  dispose: () => void;
}

export interface AircraftPbrTextures {
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  dispose: () => void;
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

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Tileable 2D periodic value noise (seamless in [0, 1]^2).
 */
function tileNoise2D(u: number, v: number, cells: number, seed: number): number {
  const px = u * cells;
  const py = v * cells;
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

function tileFbm2D(u: number, v: number, baseCells: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let cells = baseCells;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise2D(u, v, cells, seed + i * 71) * amp;
    norm += amp;
    amp *= 0.5;
    cells *= 2;
  }
  return sum / norm;
}

/**
 * Converts a periodic scalar heightfield [0..1] into a seamless tangent-space normal map via Sobel filter.
 */
function buildNormalMapFromHeight(
  heights: Float32Array,
  size: number,
  strength: number,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const tl = heights[ym * size + xm];
      const tc = heights[ym * size + x];
      const tr = heights[ym * size + xp];
      const ml = heights[y * size + xm];
      const mr = heights[y * size + xp];
      const bl = heights[yp * size + xm];
      const bc = heights[yp * size + x];
      const br = heights[yp * size + xp];

      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength;
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * strength;

      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  return configureDataTexture(data, size, false, repeatX, repeatY, maxAnisotropy);
}

function configureDataTexture(
  data: Uint8Array,
  size: number,
  isSrgb: boolean,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function buildGrayscaleTexture(
  values: Float32Array,
  size: number,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = Math.round(clamp01(values[i]) * 255);
    const p = i * 4;
    data[p] = v;
    data[p + 1] = v;
    data[p + 2] = v;
    data[p + 3] = 255;
  }
  return configureDataTexture(data, size, false, repeatX, repeatY, maxAnisotropy);
}

function createTerrainPbr(maxAnisotropy: number): PbrTextureSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  const roughs = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = tileFbm2D(u, v, 6, 4, 101);
      const ridge = 1.0 - Math.abs(tileFbm2D(u, v, 10, 3, 211) * 2.0 - 1.0);
      const grain = tileNoise2D(u, v, 48, 307);
      const h = clamp01(macro * 0.52 + ridge * 0.32 + grain * 0.16);
      const idx = y * size + x;
      heights[idx] = h;

      // Subtle rock/soil specular contrast vs matte vegetation
      roughs[idx] = clamp01(0.76 + (1.0 - ridge) * 0.16 + (grain - 0.5) * 0.08);

      // Neutral high-value micro-detail albedo that multiplies cleanly with elevation vertex colors
      const tone = 0.84 + h * 0.24 - (1.0 - ridge) * 0.06;
      const p = idx * 4;
      albedo[p] = Math.min(255, Math.round(tone * 246));
      albedo[p + 1] = Math.min(255, Math.round(tone * 248));
      albedo[p + 2] = Math.min(255, Math.round(tone * 242));
      albedo[p + 3] = 255;
    }
  }

  return {
    map: configureDataTexture(albedo, size, true, 38, 38, maxAnisotropy),
    normalMap: buildNormalMapFromHeight(heights, size, 1.35, 38, 38, maxAnisotropy),
    roughnessMap: buildGrayscaleTexture(roughs, size, 38, 38, maxAnisotropy),
  };
}

function createAsphaltPbr(maxAnisotropy: number): PbrTextureSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  const roughs = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const coarse = tileFbm2D(u, v, 8, 3, 401);
      const grit = tileNoise2D(u, v, 64, 509);
      const pebble = tileNoise2D(u, v, 128, 613);

      // Subtle expansion joint seam across pavement slabs
      const seamY = Math.abs(((v * 2) % 1) - 0.5) < 0.012 ? 0.25 : 0.0;
      const seamX = Math.abs(((u * 2) % 1) - 0.5) < 0.01 ? 0.2 : 0.0;
      const seam = Math.max(seamX, seamY);

      const h = clamp01(coarse * 0.35 + grit * 0.4 + pebble * 0.25 - seam * 0.45);
      const idx = y * size + x;
      heights[idx] = h;

      // Aggregate pebbles catch tiny micro-glints while tar crevices stay matte
      roughs[idx] = clamp01(0.68 + (1.0 - grit) * 0.24 + seam * 0.12);

      const shade = 52 + Math.round(h * 38 - seam * 22);
      const p = idx * 4;
      albedo[p] = clampByte(shade);
      albedo[p + 1] = clampByte(shade + 3);
      albedo[p + 2] = clampByte(shade + 7);
      albedo[p + 3] = 255;
    }
  }

  return {
    map: configureDataTexture(albedo, size, true, 8, 28, maxAnisotropy),
    normalMap: buildNormalMapFromHeight(heights, size, 1.55, 8, 28, maxAnisotropy),
    roughnessMap: buildGrayscaleTexture(roughs, size, 8, 28, maxAnisotropy),
  };
}

function createCorrugatedMetalPbr(maxAnisotropy: number): PbrTextureSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  const roughs = new Float32Array(size * size);
  const metals = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // 18 vertical corrugated ribs + horizontal sheet-metal seams
      const rib = Math.sin(u * Math.PI * 2 * 18) * 0.5 + 0.5;
      const shapedRib = clamp01(rib * 1.18 - 0.09);
      const horizSeam = Math.abs(((v * 3) % 1) - 0.5) < 0.012 ? 0.35 : 0.0;
      const weather = tileFbm2D(u, v, 6, 3, 709);
      const scratch = tileNoise2D(u, v, 48, 811);

      const h = clamp01(shapedRib * 0.78 + weather * 0.14 + scratch * 0.08 - horizSeam * 0.4);
      const idx = y * size + x;
      heights[idx] = h;

      // Painted galvanized steel: slightly weathered valleys, glossier raised ribs
      roughs[idx] = clamp01(0.36 + weather * 0.28 + horizSeam * 0.22 - shapedRib * 0.08);
      metals[idx] = clamp01(0.42 + shapedRib * 0.18 - weather * 0.15);

      const tone = 0.84 + shapedRib * 0.14 - weather * 0.1 - horizSeam * 0.24;
      const p = idx * 4;
      albedo[p] = clampByte(tone * 238);
      albedo[p + 1] = clampByte(tone * 242);
      albedo[p + 2] = clampByte(tone * 248);
      albedo[p + 3] = 255;
    }
  }

  return {
    map: configureDataTexture(albedo, size, true, 3, 2, maxAnisotropy),
    normalMap: buildNormalMapFromHeight(heights, size, 2.2, 3, 2, maxAnisotropy),
    roughnessMap: buildGrayscaleTexture(roughs, size, 3, 2, maxAnisotropy),
    metalnessMap: buildGrayscaleTexture(metals, size, 3, 2, maxAnisotropy),
  };
}

function createConcretePbr(maxAnisotropy: number): PbrTextureSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  const roughs = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const plaster = tileFbm2D(u, v, 8, 4, 907);
      const pores = tileNoise2D(u, v, 64, 1013);
      const panelX = Math.abs(((u * 2) % 1) - 0.5) < 0.01 ? 0.3 : 0.0;
      const panelY = Math.abs(((v * 4) % 1) - 0.5) < 0.012 ? 0.3 : 0.0;
      const groove = Math.max(panelX, panelY);

      const h = clamp01(plaster * 0.62 + pores * 0.38 - groove * 0.45);
      const idx = y * size + x;
      heights[idx] = h;
      roughs[idx] = clamp01(0.76 + (1.0 - plaster) * 0.16 + groove * 0.1);

      const tone = 0.86 + (plaster - 0.5) * 0.16 - groove * 0.18;
      const p = idx * 4;
      albedo[p] = clampByte(tone * 242);
      albedo[p + 1] = clampByte(tone * 240);
      albedo[p + 2] = clampByte(tone * 234);
      albedo[p + 3] = 255;
    }
  }

  return {
    map: configureDataTexture(albedo, size, true, 2, 2, maxAnisotropy),
    normalMap: buildNormalMapFromHeight(heights, size, 1.3, 2, 2, maxAnisotropy),
    roughnessMap: buildGrayscaleTexture(roughs, size, 2, 2, maxAnisotropy),
  };
}

function createTimberPbr(maxAnisotropy: number): PbrTextureSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  const roughs = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // 10 horizontal alpine chalet timber planks
      const plankIdx = Math.floor(v * 10);
      const plankLocalY = (v * 10) % 1;
      const bevel = Math.min(plankLocalY, 1.0 - plankLocalY);
      const groove = bevel < 0.065 ? (0.065 - bevel) / 0.065 : 0.0;

      // Elongated wood grain along X
      const grain = tileFbm2D(u * 0.5, (v * 3.5 + plankIdx * 0.27) % 1, 8, 3, 1103);
      const ring = Math.sin((grain * 12 + u * 2.0) * Math.PI) * 0.5 + 0.5;
      const plankTint = hash2(plankIdx, 7, 1201) * 0.16 - 0.08;

      const h = clamp01(0.65 + grain * 0.22 + ring * 0.13 - groove * 0.65);
      const idx = y * size + x;
      heights[idx] = h;
      roughs[idx] = clamp01(0.68 + groove * 0.24 + (1.0 - ring) * 0.12);

      const tone = clamp01(0.76 + plankTint + grain * 0.16 - groove * 0.34);
      const p = idx * 4;
      albedo[p] = clampByte(tone * 238);
      albedo[p + 1] = clampByte(tone * 212);
      albedo[p + 2] = clampByte(tone * 184);
      albedo[p + 3] = 255;
    }
  }

  return {
    map: configureDataTexture(albedo, size, true, 2, 2, maxAnisotropy),
    normalMap: buildNormalMapFromHeight(heights, size, 1.9, 2, 2, maxAnisotropy),
    roughnessMap: buildGrayscaleTexture(roughs, size, 2, 2, maxAnisotropy),
  };
}

function createRoofTilesPbr(maxAnisotropy: number): PbrTextureSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  const roughs = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const rows = 10;
      const cols = 12;
      const rowIdx = Math.floor(v * rows);
      const rowLocal = (v * rows) % 1;
      const colShift = (rowIdx % 2) * 0.5;
      const colPos = (u * cols + colShift) % 1;
      const colIdx = Math.floor(u * cols + colShift) % cols;

      // Overlapping shingle wedge profile + barrel curve
      const arch = Math.sin(colPos * Math.PI);
      const stepEdge = rowLocal < 0.1 ? rowLocal / 0.1 : 1.0;
      const mortar = colPos < 0.06 || colPos > 0.94 ? 0.35 : 0.0;
      const tileVar = hash2(colIdx, rowIdx, 1409) * 0.16 - 0.08;
      const micro = tileNoise2D(u, v, 32, 1511);

      const h = clamp01((0.35 + rowLocal * 0.45 + arch * 0.2) * stepEdge - mortar * 0.3 + micro * 0.08);
      const idx = y * size + x;
      heights[idx] = h;
      roughs[idx] = clamp01(0.64 + (1.0 - arch) * 0.18 + mortar * 0.2 + micro * 0.08);

      const tone = clamp01(0.8 + tileVar + arch * 0.12 - (1.0 - stepEdge) * 0.28 - mortar * 0.2);
      const p = idx * 4;
      albedo[p] = clampByte(tone * 242);
      albedo[p + 1] = clampByte(tone * 238);
      albedo[p + 2] = clampByte(tone * 236);
      albedo[p + 3] = 255;
    }
  }

  return {
    map: configureDataTexture(albedo, size, true, 3, 3, maxAnisotropy),
    normalMap: buildNormalMapFromHeight(heights, size, 2.0, 3, 3, maxAnisotropy),
    roughnessMap: buildGrayscaleTexture(roughs, size, 3, 3, maxAnisotropy),
  };
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Generates the complete procedural PBR texture suite for terrain, runways, airport & alpine village structures.
 */
export function createWorldPbrTextures(maxAnisotropy: number): WorldPbrTextures {
  const terrain = createTerrainPbr(maxAnisotropy);
  const asphalt = createAsphaltPbr(maxAnisotropy);
  const corrugatedMetal = createCorrugatedMetalPbr(maxAnisotropy);
  const concrete = createConcretePbr(maxAnisotropy);
  const timber = createTimberPbr(maxAnisotropy);
  const roofTiles = createRoofTilesPbr(maxAnisotropy);

  const disposeSet = (set: PbrTextureSet) => {
    set.map.dispose();
    set.normalMap.dispose();
    set.roughnessMap.dispose();
    set.metalnessMap?.dispose();
  };

  return {
    terrain,
    asphalt,
    corrugatedMetal,
    concrete,
    timber,
    roofTiles,
    dispose: () => {
      disposeSet(terrain);
      disposeSet(asphalt);
      disposeSet(corrugatedMetal);
      disposeSet(concrete);
      disposeSet(timber);
      disposeSet(roofTiles);
    },
  };
}

/**
 * Generates a tileable aerospace sheet-metal panel-line, flush rivet, and subtle brushed-aluminum
 * PBR normal + roughness map pair for all aircraft airframes.
 */
export function createAircraftPbrTextures(maxAnisotropy = 4): AircraftPbrTextures {
  const size = 256;
  const heights = new Float32Array(size * size);
  const roughs = new Float32Array(size * size);

  const panelsX = 4;
  const panelsY = 4;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      const px = (u * panelsX) % 1;
      const py = (v * panelsY) % 1;
      const ix = Math.floor(u * panelsX);
      const iy = Math.floor(v * panelsY);

      // Recessed skin panel seams
      const seamX = Math.min(px, 1 - px) < 0.018 ? 1.0 : 0.0;
      const seamY = Math.min(py, 1 - py) < 0.018 ? 1.0 : 0.0;
      const seam = Math.max(seamX, seamY);

      // Flush rivet rows along panel borders
      let rivet = 0.0;
      const nearEdgeX = Math.abs(px - 0.06) < 0.016 || Math.abs(px - 0.94) < 0.016;
      const nearEdgeY = Math.abs(py - 0.06) < 0.016 || Math.abs(py - 0.94) < 0.016;
      if (nearEdgeX) {
        const ry = ((py * 10) % 1) - 0.5;
        if (Math.abs(ry) < 0.18) rivet = 0.55;
      }
      if (nearEdgeY) {
        const rx = ((px * 10) % 1) - 0.5;
        if (Math.abs(rx) < 0.18) rivet = Math.max(rivet, 0.55);
      }

      // Per-panel subtle anodized roughness shift + brushed aluminum grain
      const panelShift = hash2(ix, iy, 1777) * 0.14 - 0.07;
      const brushed = tileNoise2D(u * 0.25, v, 64, 1871) * 0.08;
      const wear = tileFbm2D(u, v, 8, 3, 1993) * 0.1;

      const idx = y * size + x;
      heights[idx] = clamp01(0.72 + brushed * 0.5 - seam * 0.58 - rivet * 0.22);
      roughs[idx] = clamp01(0.32 + panelShift + wear + seam * 0.35 + rivet * 0.15);
    }
  }

  const normalMap = buildNormalMapFromHeight(heights, size, 1.35, 3, 3, maxAnisotropy);
  const roughnessMap = buildGrayscaleTexture(roughs, size, 3, 3, maxAnisotropy);

  return {
    normalMap,
    roughnessMap,
    dispose: () => {
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}
