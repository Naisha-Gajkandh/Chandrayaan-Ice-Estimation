/**
 * Shared data loading, decoding, coordinate, colour-ramp, rendering,
 * markdown, and URL-hash utilities for the Chandrayaan-2 DFSAR Lunar
 * South Pole Radar Proxy Explorer.
 *
 * Scientific caveat:
 *   No confirmed ice was found. Every value is a radar proxy;
 *   indices are rankings, not probabilities.
 *
 * Vanilla ES module (no bundler required).
 */

import { assetUrl, rootUrl } from './paths.js';
export { assetUrl, rootUrl };

// ---------------------------------------------------------------------------
// Constants & Palette
// ---------------------------------------------------------------------------

/** Permanent notice displayed across every page of the site. */
export const PERMANENT_NOTICE =
  'No confirmed ice was found. Every value is a radar proxy; indices are rankings, not probabilities.';

/** Mean lunar radius in metres used by the Moon south-polar stereographic projection. */
export const MOON_RADIUS_M = 1737400;

/** Canonical desaturated palette (no other colours except neutrals). */
export const PALETTE = Object.freeze({
  navy: '#0c1422',
  surface: '#121c2c',
  slate: '#55677d',
  silver: '#b9bec4',
  moonWhite: '#ece8de',
  paleIce: '#d3dfe3',
  gold: '#b79c62',
  darkGold: '#8f7a49',
});

/** RGB tuples corresponding to PALETTE entries. */
const RGB = Object.freeze({
  navy: [12, 20, 34],
  surface: [18, 28, 44],
  slate: [85, 103, 125],
  silver: [185, 190, 196],
  moonWhite: [236, 232, 222],
  paleIce: [211, 223, 227],
  gold: [183, 156, 98],
  darkGold: [143, 122, 73],
});

/** Ordered channel names inside patches.f16 ([n, 5, 64, 64]). */
export const PATCH_CHANNELS = Object.freeze([
  'LH_dB',
  'LV_dB',
  'PPR',
  'NPD',
  'incidence_deg',
]);

/** Label integer codes inside labels.i8 ([n, 64, 64]). */
export const PATCH_LABEL_CODES = Object.freeze({
  INVALID: -1,
  NEGATIVE: 0,
  POSITIVE: 1,
});

/** Default display metadata for known preprocessing and model grid layers. */
export const LAYER_SPECS = Object.freeze({
  lh: { label: 'LH backscatter', unit: 'dB', vmin: -30, vmax: 0, ramp: 'backscatter' },
  lv: { label: 'LV backscatter', unit: 'dB', vmin: -30, vmax: 0, ramp: 'backscatter' },
  ppr_log10: { label: 'log10(PPR)', unit: 'log10(LV/LH)', vmin: -0.6, vmax: 0.6, ramp: 'ratio' },
  npd: { label: 'NPD (LH-LV)/(LH+LV)', unit: 'proxy index', vmin: -0.6, vmax: 0.6, ramp: 'npd' },
  inc: { label: 'Incidence angle', unit: 'deg', vmin: 15, vmax: 35, ramp: 'backscatter' },
  valid: { label: 'Valid pixel fraction', unit: 'fraction', vmin: 0, vmax: 1, ramp: 'backscatter' },
  pilr: { label: 'Proxy Ice-Likeness Rate (PILR)', unit: 'fraction', vmin: 0, vmax: 0.6, ramp: 'ratio' },
  score: { label: 'Stored candidate score', unit: 'ranking 0-254', vmin: 0, vmax: 254, ramp: 'ratio' },
  rci: { label: 'Radar Candidate Index (RCI)', unit: 'percentile 0-100', vmin: 0, vmax: 100, ramp: 'ratio' },
});

/** Detect host CPU endianness once for fast binary TypedArray decoding. */
const IS_LITTLE_ENDIAN = (() => {
  const buf = new ArrayBuffer(2);
  new DataView(buf).setUint16(0, 0x0102, true);
  return new Uint8Array(buf)[0] === 0x02;
})();

// ---------------------------------------------------------------------------
// Internal Caches
// ---------------------------------------------------------------------------

/** @type {Promise<Array<object>> | null} */
let scenesPromise = null;
/** @type {Array<object> | null} */
let scenesCache = null;

/** @type {Promise<object> | null} */
let indexPromise = null;

/** Manifest cache keyed by `${type}:${sceneId}`. */
const manifestCache = new Map();

/** Decoded Float32Array grid cache keyed by `${sceneId}:${layerName}`. */
const gridCache = new Map();

/** In-flight grid fetch promises keyed by `${sceneId}:${layerName}`. */
const gridInflight = new Map();

/** Decoded patches cache keyed by `sceneId`. */
const patchCache = new Map();

/** Generic JSON cache keyed by relative asset path. */
const jsonCache = new Map();

// ---------------------------------------------------------------------------
// Path Resolution & Fetch Helpers (delegated to js/paths.js)
// ---------------------------------------------------------------------------

/**
 * Fetch and parse a JSON file under `web_assets/`.
 * Results are cached in memory unless `bypassCache` is true.
 *
 * @param {string} relativePath Path relative to `web_assets/`
 * @param {boolean} [bypassCache=false]
 * @returns {Promise<any>}
 */
export async function fetchJson(relativePath, bypassCache = false) {
  const clean = String(relativePath).replace(/^\/+/, '');
  if (!bypassCache && jsonCache.has(clean)) {
    return jsonCache.get(clean);
  }

  const url = assetUrl(clean);
  const promise = (async () => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch JSON (${response.status} ${response.statusText}): ${url}`);
    }
    return response.json();
  })();

  if (!bypassCache) {
    jsonCache.set(clean, promise);
  }
  try {
    return await promise;
  } catch (err) {
    if (!bypassCache) {
      jsonCache.delete(clean);
    }
    throw err;
  }
}

/**
 * Fetch a plain-text or Markdown file under `web_assets/`.
 *
 * @param {string} relativePath Path relative to `web_assets/`
 * @returns {Promise<string>}
 */
export async function fetchText(relativePath) {
  const url = assetUrl(relativePath);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch text (${response.status} ${response.statusText}): ${url}`);
  }
  return response.text();
}

/**
 * Fetch a binary file under `web_assets/` as an ArrayBuffer.
 *
 * @param {string} relativePath Path relative to `web_assets/`
 * @returns {Promise<ArrayBuffer>}
 */
export async function fetchBinary(relativePath) {
  const url = assetUrl(relativePath);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch binary (${response.status} ${response.statusText}): ${url}`);
  }
  return response.arrayBuffer();
}

/**
 * Clear all in-memory caches (scenes, manifests, decoded grids, patches, JSON).
 */
export function clearCache() {
  scenesPromise = null;
  scenesCache = null;
  indexPromise = null;
  manifestCache.clear();
  gridCache.clear();
  gridInflight.clear();
  patchCache.clear();
  jsonCache.clear();
}

// ---------------------------------------------------------------------------
// 1. Grid Loading & Decoding
// ---------------------------------------------------------------------------

/**
 * Infer whether a layer belongs to `model` or `preprocessing` grids.
 *
 * @param {string} layerName
 * @param {object} [manifest]
 * @returns {'preprocessing' | 'model'}
 */
function inferGridType(layerName, manifest) {
  if (layerName === 'score' || layerName === 'rci') {
    return 'model';
  }
  if (manifest && !manifest.hist && manifest.layers && (manifest.layers.score || manifest.layers.rci)) {
    return 'model';
  }
  return 'preprocessing';
}

/**
 * Fetch and cache a grid `manifest.json` for a scene.
 *
 * @param {string} sceneId Scene acquisition ID (e.g. `ch2_sar_ncxl_20251003t123305739`)
 * @param {'preprocessing' | 'model'} [type='preprocessing'] Grid source folder
 * @returns {Promise<object>} Parsed manifest JSON
 */
export async function loadManifest(sceneId, type = 'preprocessing') {
  if (!sceneId) {
    throw new Error('loadManifest: sceneId is required');
  }
  if (type !== 'preprocessing' && type !== 'model') {
    throw new Error(`loadManifest: invalid type "${type}", expected "preprocessing" or "model"`);
  }

  const cacheKey = `${type}:${sceneId}`;
  if (manifestCache.has(cacheKey)) {
    return manifestCache.get(cacheKey);
  }

  const promise = fetchJson(`${type}/grids/${encodeURIComponent(sceneId)}/manifest.json`, true);
  manifestCache.set(cacheKey, promise);
  try {
    const manifest = await promise;
    manifestCache.set(cacheKey, manifest);
    return manifest;
  } catch (err) {
    manifestCache.delete(cacheKey);
    throw err;
  }
}

/**
 * Decode a raw little-endian binary buffer (Uint16 or Uint8) using a layer spec:
 *   value = raw / scale + offset; raw === nodata => NaN.
 *
 * @param {ArrayBuffer} buffer Raw binary layer file
 * @param {object} spec Layer spec `{ dtype, scale, offset, nodata }`
 * @param {number} [expectedCount] Optional expected cell count (`grid_h * grid_w`)
 * @returns {Float32Array}
 */
export function decodeGridBuffer(buffer, spec, expectedCount) {
  if (!spec || !spec.dtype) {
    throw new Error('decodeGridBuffer: layer spec with dtype is required');
  }

  const dtype = spec.dtype;
  const scale = Number(spec.scale ?? 1);
  const offset = Number(spec.offset ?? 0);
  const nodata = spec.nodata;

  let rawArray;
  if (dtype === 'u16') {
    if (IS_LITTLE_ENDIAN && buffer.byteLength % 2 === 0) {
      rawArray = new Uint16Array(buffer);
    } else {
      const count = Math.floor(buffer.byteLength / 2);
      const view = new DataView(buffer);
      rawArray = new Uint16Array(count);
      for (let i = 0; i < count; i++) {
        rawArray[i] = view.getUint16(i * 2, true);
      }
    }
  } else if (dtype === 'u8') {
    rawArray = new Uint8Array(buffer);
  } else {
    throw new Error(`decodeGridBuffer: unsupported dtype "${dtype}"`);
  }

  const len = expectedCount ? Math.min(expectedCount, rawArray.length) : rawArray.length;
  const out = new Float32Array(len);
  const invScale = 1 / scale;

  for (let i = 0; i < len; i++) {
    const raw = rawArray[i];
    if (raw === nodata) {
      out[i] = NaN;
    } else {
      out[i] = raw * invScale + offset;
    }
  }

  return out;
}

/**
 * Fetch and decode a binary grid layer into a `Float32Array`.
 * Results are cached in a `Map` keyed by `${sceneId}+${layerName}`.
 *
 * @param {string} sceneId Scene acquisition ID
 * @param {string} layerName Layer key in `manifest.layers` (e.g. `lh`, `ppr_log10`, `ge4`, `score`, `rci`)
 * @param {object} [manifest] Optional pre-loaded manifest; loaded automatically if omitted
 * @returns {Promise<Float32Array>} Decoded values (`NaN` where `raw === nodata`)
 */
export async function loadGrid(sceneId, layerName, manifest) {
  if (!sceneId || !layerName) {
    throw new Error('loadGrid: sceneId and layerName are required');
  }

  const cacheKey = `${sceneId}+${layerName}`;
  if (gridCache.has(cacheKey)) {
    return gridCache.get(cacheKey);
  }
  if (gridInflight.has(cacheKey)) {
    return gridInflight.get(cacheKey);
  }

  const promise = (async () => {
    const type = inferGridType(layerName, manifest);
    const resolvedManifest = manifest || (await loadManifest(sceneId, type));
    const spec = resolvedManifest?.layers?.[layerName];
    if (!spec) {
      throw new Error(
        `Layer "${layerName}" not found in ${type} manifest for scene "${sceneId}"`
      );
    }

    const relPath = `${type}/grids/${encodeURIComponent(sceneId)}/${spec.file}`;
    const buffer = await fetchBinary(relPath);
    const expectedCount =
      resolvedManifest.grid_h && resolvedManifest.grid_w
        ? resolvedManifest.grid_h * resolvedManifest.grid_w
        : undefined;

    const decoded = decodeGridBuffer(buffer, spec, expectedCount);
    gridCache.set(cacheKey, decoded);
    return decoded;
  })();

  gridInflight.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    gridInflight.delete(cacheKey);
  }
}

// ---------------------------------------------------------------------------
// 2. Coordinate Conversion (Moon South-Polar Stereographic, No PROJ)
// ---------------------------------------------------------------------------

/**
 * Convert a 0-based grid `(row, col)` cell index to Moon south-polar
 * stereographic coordinates `{ x, y }` in metres at the cell centre.
 *
 * @param {number} row 0-based row index (top-down)
 * @param {number} col 0-based column index (left-right)
 * @param {object} manifest Grid manifest containing `x0`, `y0`, and `cell_m`
 * @returns {{ x: number, y: number }}
 */
export function cellToMetres(row, col, manifest) {
  if (!manifest) {
    throw new Error('cellToMetres: manifest is required');
  }
  const cellM = manifest.cell_m ?? 128;
  const x = manifest.x0 + (col + 0.5) * cellM;
  const y = manifest.y0 - (row + 0.5) * cellM;
  return { x, y };
}

/**
 * Convert Moon south-polar stereographic `(x, y)` metres to integer `(row, col)`
 * indices in the given grid manifest.
 *
 * @param {number} x Easting in metres
 * @param {number} y Northing in metres
 * @param {object} manifest Grid manifest containing `x0`, `y0`, `cell_m`, `grid_h`, `grid_w`
 * @returns {{ row: number, col: number, inBounds: boolean }}
 */
export function metresToCell(x, y, manifest) {
  const cellM = manifest.cell_m ?? 128;
  const col = Math.floor((x - manifest.x0) / cellM);
  const row = Math.floor((manifest.y0 - y) / cellM);
  const inBounds =
    row >= 0 &&
    col >= 0 &&
    row < (manifest.grid_h ?? Infinity) &&
    col < (manifest.grid_w ?? Infinity);
  return { row, col, inBounds };
}

/**
 * Convert Moon south-polar stereographic `(x, y)` metres to planetocentric `{ lat, lon }` degrees.
 * Formula:
 *   lat = degrees(2 * atan(hypot(x, y) / (2 * 1737400))) - 90
 *   lon = degrees(atan2(x, y))
 *
 * When a `scene` object is passed as the third argument, lat/lon are ONLY returned
 * when `scene.georef_ok === true` (returns `null` otherwise).
 *
 * @param {number} x X coordinate in metres
 * @param {number} y Y coordinate in metres
 * @param {object} [scene] Optional scene object to enforce `georef_ok === true`
 * @returns {{ lat: number, lon: number } | null}
 */
export function metresToLatLon(x, y, scene) {
  if (arguments.length >= 3) {
    if (!scene || scene.georef_ok !== true) {
      return null;
    }
  }
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }

  const radToDeg = 180 / Math.PI;
  const r = Math.hypot(x, y);
  const lat = 2 * Math.atan(r / (2 * MOON_RADIUS_M)) * radToDeg - 90;
  const lon = Math.atan2(x, y) * radToDeg;
  return { lat, lon };
}

/**
 * Convert a grid `(row, col)` cell to `{ lat, lon }` in degrees, returning `null`
 * unless `scene.georef_ok === true`.
 *
 * @param {number} row
 * @param {number} col
 * @param {object} manifest
 * @param {object} scene
 * @returns {{ lat: number, lon: number } | null}
 */
export function cellToLatLon(row, col, manifest, scene) {
  if (!scene || scene.georef_ok !== true) {
    return null;
  }
  const { x, y } = cellToMetres(row, col, manifest);
  return metresToLatLon(x, y, scene);
}

// ---------------------------------------------------------------------------
// 3. Colour Ramps (Monotonic Lightness, 256-Entry LUTs)
// ---------------------------------------------------------------------------

/**
 * Clamp a scalar into `[0, 1]`.
 * @param {number} t
 * @returns {number}
 */
function clamp01(t) {
  if (!(t >= 0)) return 0;
  if (t >= 1) return 1;
  return t;
}

/**
 * Build a 256-entry RGBA lookup table and return a fast ramp function `ramp(t)`.
 * Each stop is `{ pos: 0..1, rgba: [r, g, b, a] }`.
 * The returned function has `_lut` (`Uint8ClampedArray(1024)`) attached for tight loops.
 *
 * @param {Array<{ pos: number, rgba: [number, number, number, number] }>} stops
 * @returns {((t: number) => [number, number, number, number]) & { _lut: Uint8ClampedArray }}
 */
function createRampLUT(stops) {
  const lut = new Uint8ClampedArray(256 * 4);

  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];

    for (let k = 0; k < stops.length - 1; k++) {
      if (t >= stops[k].pos && t <= stops[k + 1].pos) {
        s0 = stops[k];
        s1 = stops[k + 1];
        break;
      }
    }

    const span = s1.pos - s0.pos;
    const f = span > 0 ? (t - s0.pos) / span : 0;
    const base = i * 4;
    lut[base] = Math.round(s0.rgba[0] + (s1.rgba[0] - s0.rgba[0]) * f);
    lut[base + 1] = Math.round(s0.rgba[1] + (s1.rgba[1] - s0.rgba[1]) * f);
    lut[base + 2] = Math.round(s0.rgba[2] + (s1.rgba[2] - s0.rgba[2]) * f);
    lut[base + 3] = Math.round(s0.rgba[3] + (s1.rgba[3] - s0.rgba[3]) * f);
  }

  /**
   * @param {number} t Normalized value in [0, 1]
   * @returns {[number, number, number, number]} RGBA 0-255
   */
  const rampFn = (t) => {
    const idx = Math.round(clamp01(t) * 255) * 4;
    return [lut[idx], lut[idx + 1], lut[idx + 2], lut[idx + 3]];
  };

  rampFn._lut = lut;
  return rampFn;
}

/**
 * Backscatter colour ramp (`lh`, `lv`, `inc`, `valid`):
 * `#0c1422` (deep space navy) -> `#b9bec4` (silver) -> `#ece8de` (moon white).
 * Strictly monotonic lightness.
 */
export const colourRampBackscatter = createRampLUT([
  { pos: 0.0, rgba: [...RGB.navy, 255] },
  { pos: 0.65, rgba: [...RGB.silver, 255] },
  { pos: 1.0, rgba: [...RGB.moonWhite, 255] },
]);

/**
 * Ratios and proxy index colour ramp (`ppr_log10`, `pilr`, `ge*`, `score`, `rci`):
 * `#0c1422` (navy) -> `#55677d` (slate) -> `#b79c62` (lunar gold) -> `#ece8de` (moon white).
 * Strictly monotonic lightness.
 */
export const colourRampRatio = createRampLUT([
  { pos: 0.0, rgba: [...RGB.navy, 255] },
  { pos: 0.35, rgba: [...RGB.slate, 255] },
  { pos: 0.7, rgba: [...RGB.gold, 255] },
  { pos: 1.0, rgba: [...RGB.moonWhite, 255] },
]);

/**
 * Diverging NPD colour ramp (centered at `t = 0.5`):
 * `#d3dfe3` (pale ice) -> `#ece8de` (moon white) -> `#8f7a49` (dark gold).
 */
export const colourRampNPD = createRampLUT([
  { pos: 0.0, rgba: [...RGB.paleIce, 255] },
  { pos: 0.5, rgba: [...RGB.moonWhite, 255] },
  { pos: 1.0, rgba: [...RGB.darkGold, 255] },
]);

/**
 * Threshold overlay colour ramp:
 * Lunar gold (`#b79c62`) with alpha scaling from 0 to 255 (never red).
 */
export const colourRampThreshold = createRampLUT([
  { pos: 0.0, rgba: [...RGB.gold, 0] },
  { pos: 1.0, rgba: [...RGB.gold, 255] },
]);

/**
 * Return the recommended colour ramp function for a given layer name.
 *
 * @param {string} layerName
 * @returns {((t: number) => [number, number, number, number]) & { _lut: Uint8ClampedArray }}
 */
export function getRampForLayer(layerName) {
  if (layerName === 'npd') {
    return colourRampNPD;
  }
  if (layerName === 'lh' || layerName === 'lv' || layerName === 'inc' || layerName === 'valid') {
    return colourRampBackscatter;
  }
  return colourRampRatio;
}

// ---------------------------------------------------------------------------
// 4. Scenes & Index Data
// ---------------------------------------------------------------------------

/**
 * Load and cache `web_assets/index.json`.
 *
 * @returns {Promise<object>}
 */
export async function loadIndex() {
  if (!indexPromise) {
    indexPromise = fetchJson('index.json').catch((err) => {
      indexPromise = null;
      throw err;
    });
  }
  return indexPromise;
}

/**
 * Fetch and cache `web_assets/preprocessing/scenes.json` (array of 7 scene objects).
 *
 * @returns {Promise<Array<object>>}
 */
export async function loadScenes() {
  if (scenesCache) {
    return scenesCache;
  }
  if (!scenesPromise) {
    scenesPromise = fetchJson('preprocessing/scenes.json')
      .then((scenes) => {
        scenesCache = scenes;
        return scenes;
      })
      .catch((err) => {
        scenesPromise = null;
        throw err;
      });
  }
  return scenesPromise;
}

/**
 * Synchronously retrieve a cached scene object by `id` or `short` ID.
 * Call `await loadScenes()` first; returns `null` if scenes are not loaded or ID is unknown.
 *
 * @param {string} id Scene `id` or `short` identifier
 * @returns {object | null}
 */
export function getScene(id) {
  if (!scenesCache) {
    return null;
  }
  if (!id) {
    return null;
  }
  return (
    scenesCache.find((s) => s.id === id || s.short === id) ||
    null
  );
}

/**
 * Asynchronous version of `getScene(id)` that ensures `loadScenes()` has completed first.
 *
 * @param {string} id Scene `id` or `short` identifier
 * @returns {Promise<object | null>}
 */
export async function fetchScene(id) {
  const scenes = await loadScenes();
  return scenes.find((s) => s.id === id || s.short === id) || null;
}

/**
 * Format a scene's acquisition date as `YYYY-MM-DD` (e.g. `"2025-10-03"`).
 * Accepts a scene object or a date/scene ID string.
 *
 * @param {object | string} scene
 * @returns {string}
 */
export function getSceneShortDate(scene) {
  if (!scene) return '';

  const rawDate =
    typeof scene === 'string'
      ? scene
      : scene.date || scene.short || scene.id || scene.manifest?.scene_start || '';

  const isoMatch = String(rawDate).match(/(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  const compactMatch = String(rawDate).match(/(\d{4})(\d{2})(\d{2})/);
  if (compactMatch) {
    return `${compactMatch[1]}-${compactMatch[2]}-${compactMatch[3]}`;
  }

  return String(rawDate);
}

/**
 * Format a scene's acquisition date and UTC time as `YYYY-MM-DD HH:MM`
 * from its `id` or `short` identifier (e.g. `20251106t181422757` -> `"2025-11-06 18:14"`).
 * Distinguishes multiple acquisitions on the same day.
 *
 * @param {object | string} scene
 * @returns {string}
 */
export function getSceneDateTime(scene) {
  if (!scene) return '';
  const raw =
    typeof scene === 'string'
      ? scene
      : scene.short || scene.id || scene.manifest?.scene_start || scene.date || '';
  const m = String(raw).match(/(\d{4})(\d{2})(\d{2})t(\d{2})(\d{2})/i);
  if (m) {
    return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}`;
  }
  const iso = String(raw).match(/(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/i);
  if (iso) {
    return `${iso[1]}-${iso[2]}-${iso[3]} ${iso[4]}:${iso[5]}`;
  }
  return getSceneShortDate(scene);
}

/**
 * Human-readable scene label combining date, time, band, and split role,
 * e.g. `"2025-11-06 18:14 (L-band, train)"`.
 *
 * @param {object} scene
 * @returns {string}
 */
export function formatSceneLabel(scene) {
  if (!scene) return '';
  const dt = getSceneDateTime(scene);
  const band = scene.band ? `${scene.band}-band` : '';
  const role = scene.role || '';
  const detail = [band, role].filter(Boolean).join(', ');
  return detail ? `${dt} (${detail})` : dt;
}

/**
 * Compute tight column/row bounding box of valid cells (`validGrid[i] > 0`)
 * so diagonal swath grids can be fitted to fill the viewport.
 *
 * @param {ArrayLike<number>} validGrid
 * @param {number} width
 * @param {number} height
 * @returns {{ minCol: number, maxCol: number, minRow: number, maxRow: number, boxWidth: number, boxHeight: number }}
 */
export function computeValidBounds(validGrid, width, height) {
  if (!validGrid || !width || !height) {
    return { minCol: 0, maxCol: Math.max(0, width - 1), minRow: 0, maxRow: Math.max(0, height - 1), boxWidth: width || 1, boxHeight: height || 1 };
  }
  let minCol = width;
  let maxCol = -1;
  let minRow = height;
  let maxRow = -1;
  for (let r = 0; r < height; r++) {
    const rowOff = r * width;
    for (let c = 0; c < width; c++) {
      const v = validGrid[rowOff + c];
      if (Number.isFinite(v) && v > 0) {
        if (c < minCol) minCol = c;
        if (c > maxCol) maxCol = c;
        if (r < minRow) minRow = r;
        if (r > maxRow) maxRow = r;
      }
    }
  }
  if (maxCol < minCol || maxRow < minRow) {
    return { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1, boxWidth: width, boxHeight: height };
  }
  return {
    minCol,
    maxCol,
    minRow,
    maxRow,
    boxWidth: maxCol - minCol + 1,
    boxHeight: maxRow - minRow + 1,
  };
}

// ---------------------------------------------------------------------------
// 5. Histogram Helpers
// ---------------------------------------------------------------------------

/**
 * Retrieve a histogram object `{ range, counts, bins? }` from a grid manifest.
 * Known names: `log10_ppr`, `lh_db`, `lv_db`, `lh_lv_joint`.
 *
 * @param {object} manifest Grid manifest
 * @param {string} name Histogram key inside `manifest.hist`
 * @returns {{ range: [number, number], counts: Array, bins?: number } | null}
 */
export function getHistogram(manifest, name) {
  const hist = manifest?.hist?.[name];
  if (!hist || !Array.isArray(hist.range) || !Array.isArray(hist.counts)) {
    return null;
  }
  const result = {
    range: [hist.range[0], hist.range[1]],
    counts: hist.counts,
  };
  if (hist.bins !== undefined) {
    result.bins = hist.bins;
  }
  return result;
}

/**
 * Compute the fraction of counts in a 1D histogram strictly above `threshold`,
 * using proportional splitting across the bin that straddles `threshold`.
 * `threshold` must be in the same units as `hist.range` (e.g. `Math.log10(ppr)` for `log10_ppr`).
 *
 * @param {{ range: [number, number], counts: number[] }} hist
 * @param {number} threshold
 * @returns {number} Share in `[0, 1]`
 */
export function histogramShare(hist, threshold) {
  if (!hist || !Array.isArray(hist.counts) || hist.counts.length === 0) {
    return 0;
  }
  const counts = hist.counts;
  const n = counts.length;
  const [min, max] = hist.range;
  const span = max - min;
  if (!(span > 0)) {
    return 0;
  }

  let total = 0;
  for (let i = 0; i < n; i++) {
    total += counts[i];
  }
  if (!(total > 0)) {
    return 0;
  }

  if (threshold <= min) return 1;
  if (threshold >= max) return 0;

  const binWidth = span / n;
  let above = 0;

  for (let i = 0; i < n; i++) {
    const c = counts[i];
    if (c <= 0) continue;
    const binStart = min + i * binWidth;
    const binEnd = binStart + binWidth;
    if (binStart >= threshold) {
      above += c;
    } else if (binEnd > threshold) {
      above += c * ((binEnd - threshold) / binWidth);
    }
  }

  return above / total;
}

// ---------------------------------------------------------------------------
// 6. Float16 Decoder & Patch Loader
// ---------------------------------------------------------------------------

/**
 * Decode a single IEEE 754 binary16 (half-precision) unsigned 16-bit integer
 * to a JavaScript Number.
 *
 * @param {number} uint16 16-bit unsigned integer (`0..65535`)
 * @returns {number}
 */
export function decodeFloat16(uint16) {
  const sign = uint16 & 0x8000 ? -1 : 1;
  const exp = (uint16 & 0x7c00) >> 10;
  const frac = uint16 & 0x03ff;

  if (exp === 0) {
    if (frac === 0) {
      return sign === -1 ? -0 : 0;
    }
    return sign * Math.pow(2, -14) * (frac / 1024);
  }
  if (exp === 0x1f) {
    return frac ? NaN : sign * Infinity;
  }
  return sign * Math.pow(2, exp - 15) * (1 + frac / 1024);
}

/** Lazy 65536-entry Float32 lookup table for fast decoding of `patches.f16`. */
let float16Lut = null;

function getFloat16Lut() {
  if (!float16Lut) {
    float16Lut = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) {
      float16Lut[i] = decodeFloat16(i);
    }
  }
  return float16Lut;
}

/**
 * Load and decode `patches.json`, `patches.f16` (`float16 [n, 5, 64, 64]`),
 * and `labels.i8` (`int8 [n, 64, 64]`) for a scene.
 *
 * @param {string} sceneId Scene acquisition ID
 * @returns {Promise<{
 *   scene: string,
 *   n: number,
 *   shape: number[],
 *   channels: string[],
 *   meta: object,
 *   rows: Array<object>,
 *   patchesData: Float32Array,
 *   labelsData: Int8Array,
 *   patches: Array<{ meta: object, channels: Float32Array[], label: Int8Array }>
 * }>}
 */
export async function loadPatches(sceneId) {
  if (!sceneId) {
    throw new Error('loadPatches: sceneId is required');
  }
  if (patchCache.has(sceneId)) {
    return patchCache.get(sceneId);
  }

  const baseDir = `preprocessing/patches/${encodeURIComponent(sceneId)}`;
  const promise = (async () => {
    const [meta, patchesBuf, labelsBuf] = await Promise.all([
      fetchJson(`${baseDir}/patches.json`),
      fetchBinary(`${baseDir}/patches.f16`),
      fetchBinary(`${baseDir}/labels.i8`),
    ]);

    const shape = meta.shape || [meta.n, 5, 64, 64];
    const [n, numChannels, h, w] = shape;
    const channelSize = h * w;
    const patchStride = numChannels * channelSize;
    const totalFloats = n * patchStride;

    let rawU16;
    if (IS_LITTLE_ENDIAN && patchesBuf.byteLength % 2 === 0) {
      rawU16 = new Uint16Array(patchesBuf);
    } else {
      const count = Math.floor(patchesBuf.byteLength / 2);
      const view = new DataView(patchesBuf);
      rawU16 = new Uint16Array(count);
      for (let i = 0; i < count; i++) {
        rawU16[i] = view.getUint16(i * 2, true);
      }
    }

    const lut = getFloat16Lut();
    const len = Math.min(totalFloats, rawU16.length);
    const patchesData = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      patchesData[i] = lut[rawU16[i]];
    }

    const labelsData = new Int8Array(labelsBuf);
    const rows = Array.isArray(meta.rows) ? meta.rows : [];
    const patches = new Array(n);

    for (let i = 0; i < n; i++) {
      const chViews = new Array(numChannels);
      const pBase = i * patchStride;
      for (let c = 0; c < numChannels; c++) {
        const cStart = pBase + c * channelSize;
        chViews[c] = patchesData.subarray(cStart, cStart + channelSize);
      }
      const lStart = i * channelSize;
      patches[i] = {
        meta: rows[i] || null,
        channels: chViews,
        label: labelsData.subarray(lStart, lStart + channelSize),
      };
    }

    const result = {
      scene: meta.scene || sceneId,
      n,
      shape,
      channels: meta.channels || [...PATCH_CHANNELS],
      meta,
      rows,
      patchesData,
      labelsData,
      patches,
    };

    patchCache.set(sceneId, result);
    return result;
  })();

  patchCache.set(sceneId, promise);
  try {
    return await promise;
  } catch (err) {
    patchCache.delete(sceneId);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// 7. PPR Threshold Helpers
// ---------------------------------------------------------------------------

/**
 * Find the two `ge*` layers in `manifest.thresholds` that bracket `threshold`
 * and compute the linear interpolation weight `alpha` in `[0, 1]`.
 *
 * @param {object} manifest Preprocessing grid manifest with `thresholds` array
 * @param {number} threshold Linear PPR threshold
 * @returns {{
 *   loIndex: number,
 *   hiIndex: number,
 *   loLayer: string,
 *   hiLayer: string,
 *   loThreshold: number,
 *   hiThreshold: number,
 *   alpha: number
 * }}
 */
export function findThresholdBracket(manifest, threshold) {
  const thresholds = manifest?.thresholds;
  if (!Array.isArray(thresholds) || thresholds.length === 0) {
    throw new Error('findThresholdBracket: manifest.thresholds array is required');
  }

  const last = thresholds.length - 1;
  if (threshold <= thresholds[0]) {
    return {
      loIndex: 0,
      hiIndex: 0,
      loLayer: 'ge0',
      hiLayer: 'ge0',
      loThreshold: thresholds[0],
      hiThreshold: thresholds[0],
      alpha: 0,
    };
  }
  if (threshold >= thresholds[last]) {
    return {
      loIndex: last,
      hiIndex: last,
      loLayer: `ge${last}`,
      hiLayer: `ge${last}`,
      loThreshold: thresholds[last],
      hiThreshold: thresholds[last],
      alpha: 0,
    };
  }

  let loIndex = 0;
  for (let i = 0; i < last; i++) {
    if (threshold >= thresholds[i] && threshold <= thresholds[i + 1]) {
      loIndex = i;
      break;
    }
  }
  const hiIndex = loIndex + 1;
  const loThreshold = thresholds[loIndex];
  const hiThreshold = thresholds[hiIndex];
  const span = hiThreshold - loThreshold;
  const alpha = span > 0 ? (threshold - loThreshold) / span : 0;

  return {
    loIndex,
    hiIndex,
    loLayer: `ge${loIndex}`,
    hiLayer: `ge${hiIndex}`,
    loThreshold,
    hiThreshold,
    alpha,
  };
}

/**
 * Find the two `ge0..ge13` layers bracketing `threshold` in `manifest.thresholds`,
 * load both grids, and linearly interpolate them cell-by-cell into a `Float32Array`.
 *
 * @param {object} manifest Preprocessing grid manifest (must include `scene` and `thresholds`)
 * @param {number} threshold Linear PPR threshold
 * @returns {Promise<Float32Array>} Interpolated fraction grid (`NaN` where no data)
 */
export async function interpolateGeLayers(manifest, threshold) {
  if (!manifest || !manifest.scene) {
    throw new Error('interpolateGeLayers: manifest with scene ID is required');
  }

  const bracket = findThresholdBracket(manifest, threshold);
  const sceneId = manifest.scene;

  if (bracket.loIndex === bracket.hiIndex || bracket.alpha === 0) {
    const grid = await loadGrid(sceneId, bracket.loLayer, manifest);
    return new Float32Array(grid);
  }
  if (bracket.alpha === 1) {
    const grid = await loadGrid(sceneId, bracket.hiLayer, manifest);
    return new Float32Array(grid);
  }

  const [gridLo, gridHi] = await Promise.all([
    loadGrid(sceneId, bracket.loLayer, manifest),
    loadGrid(sceneId, bracket.hiLayer, manifest),
  ]);

  const len = Math.min(gridLo.length, gridHi.length);
  const out = new Float32Array(len);
  const a = bracket.alpha;
  const oneMinusA = 1 - a;

  for (let i = 0; i < len; i++) {
    const v0 = gridLo[i];
    const v1 = gridHi[i];
    if (Number.isNaN(v0) || Number.isNaN(v1)) {
      out[i] = NaN;
    } else {
      out[i] = v0 * oneMinusA + v1 * a;
    }
  }

  return out;
}

/**
 * Return the scene's Otsu PPR threshold (`threshold_ppr`).
 *
 * @param {object} scene Scene object from `scenes.json` or grid `manifest.json`
 * @returns {number | null}
 */
export function getOtsuThreshold(scene) {
  if (!scene) return null;
  if (typeof scene.threshold_ppr === 'number') {
    return scene.threshold_ppr;
  }
  if (typeof scene.manifest?.label_threshold_ppr === 'number') {
    return scene.manifest.label_threshold_ppr;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 8. Canvas Rendering
// ---------------------------------------------------------------------------

/**
 * Convert a decoded 2D grid (`Float32Array` or `ArrayLike<number>`) into an `ImageData`
 * buffer using a colour ramp function and `[vmin, vmax]` range.
 * Non-finite values (`NaN`, `Infinity`) are rendered fully transparent (`alpha = 0`).
 *
 * @param {ArrayLike<number>} data Row-major grid data (`width * height`)
 * @param {number} width Grid width in pixels
 * @param {number} height Grid height in pixels
 * @param {(t: number) => [number, number, number, number]} rampFn Colour ramp function
 * @param {number} vmin Minimum value mapped to `t = 0`
 * @param {number} vmax Maximum value mapped to `t = 1`
 * @returns {ImageData}
 */
export function renderLayerToImageData(data, width, height, rampFn, vmin, vmax) {
  const total = width * height;
  const imgData =
    typeof ImageData !== 'undefined'
      ? new ImageData(width, height)
      : { width, height, data: new Uint8ClampedArray(total * 4) };

  const pixels = imgData.data;
  const span = vmax - vmin;
  const invSpan = span !== 0 ? 1 / span : 0;
  const lut = rampFn && rampFn._lut ? rampFn._lut : null;
  const len = Math.min(total, data.length);

  for (let i = 0; i < len; i++) {
    const val = data[i];
    const p = i * 4;
    if (!Number.isFinite(val)) {
      pixels[p] = 0;
      pixels[p + 1] = 0;
      pixels[p + 2] = 0;
      pixels[p + 3] = 0;
      continue;
    }

    const t = span !== 0 ? clamp01((val - vmin) * invSpan) : 0.5;
    if (lut) {
      const idx = Math.round(t * 255) * 4;
      pixels[p] = lut[idx];
      pixels[p + 1] = lut[idx + 1];
      pixels[p + 2] = lut[idx + 2];
      pixels[p + 3] = lut[idx + 3];
    } else {
      const rgba = rampFn(t);
      pixels[p] = rgba[0];
      pixels[p + 1] = rgba[1];
      pixels[p + 2] = rgba[2];
      pixels[p + 3] = rgba[3];
    }
  }

  return imgData;
}

/**
 * Render a decoded 2D grid layer onto a `<canvas>` element.
 * Resizes the canvas backing store to `width x height` when needed.
 *
 * @param {HTMLCanvasElement} canvas Target canvas element
 * @param {ArrayLike<number>} data Row-major grid data
 * @param {number} width Grid width in pixels
 * @param {number} height Grid height in pixels
 * @param {(t: number) => [number, number, number, number]} rampFn Colour ramp function
 * @param {number} vmin Minimum value mapped to `t = 0`
 * @param {number} vmax Maximum value mapped to `t = 1`
 * @returns {ImageData}
 */
export function renderLayer(canvas, data, width, height, rampFn, vmin, vmax) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    throw new Error('renderLayer: valid HTMLCanvasElement is required');
  }
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;

  const ctx = canvas.getContext('2d');
  const imgData = renderLayerToImageData(data, width, height, rampFn, vmin, vmax);
  ctx.putImageData(imgData, 0, 0);
  return imgData;
}

// ---------------------------------------------------------------------------
// 9. Simple Markdown Renderer
// ---------------------------------------------------------------------------

/**
 * Escape HTML special characters before applying inline Markdown replacements.
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Render inline Markdown tokens (code, links, bold, italic) on an already-escaped string.
 * @param {string} escapedText
 * @returns {string}
 */
function renderInlineMarkdown(escapedText) {
  const codeSpans = [];
  let text = escapedText.replace(/`([^`]+)`/g, (_, code) => {
    const token = `\u0000CODE${codeSpans.length}\u0000`;
    codeSpans.push(`<code>${code}</code>`);
    return token;
  });

  // Links: [label](url) - reject unsafe schemes like javascript:
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, rawUrl) => {
    const decodedUrl = rawUrl.replace(/&amp;/g, '&');
    const safeScheme = /^(https?:\/\/|mailto:|\/|\.{1,2}\/|#)/i.test(decodedUrl);
    if (!safeScheme) {
      return label;
    }
    const isExternal = /^https?:\/\//i.test(decodedUrl);
    const attrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<a href="${rawUrl}"${attrs}>${label}</a>`;
  });

  // Bold (**text** or __text__)
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__([^_]+)__/g, '<strong>$1</strong>');

  // Italic (*text* or _text_)
  text = text.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
  text = text.replace(/(^|[^\w])_([^_]+)_(?![\w])/g, '$1<em>$2</em>');

  // Restore inline code spans
  text = text.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)]);
  return text;
}

/**
 * Convert basic Markdown (headings, paragraphs, bold, italic, unordered/ordered
 * lists, blockquotes, links, inline/fenced code, horizontal rules) to clean HTML.
 *
 * @param {string} text Markdown source text
 * @returns {string} Rendered HTML string
 */
export function renderMarkdown(text) {
  if (!text) return '';

  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const html = [];
  let inCodeBlock = false;
  let codeLines = [];
  let listType = null; // 'ul' | 'ol' | null
  let paragraphLines = [];

  const flushParagraph = () => {
    if (paragraphLines.length > 0) {
      const joined = paragraphLines.map((l) => renderInlineMarkdown(escapeHtml(l))).join(' ');
      html.push(`<p>${joined}</p>`);
      paragraphLines = [];
    }
  };

  const closeList = () => {
    if (listType) {
      html.push(`</${listType}>`);
      listType = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Fenced code blocks ```
    if (/^\s*```/.test(line)) {
      flushParagraph();
      closeList();
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLines = [];
      } else {
        html.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        inCodeBlock = false;
        codeLines = [];
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();

    // Blank line closes paragraphs and lists
    if (trimmed === '') {
      flushParagraph();
      closeList();
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      flushParagraph();
      closeList();
      html.push('<hr>');
      continue;
    }

    // Headings (# through ######)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      flushParagraph();
      closeList();
      const level = headingMatch[1].length;
      const content = renderInlineMarkdown(escapeHtml(headingMatch[2]));
      html.push(`<h${level}>${content}</h${level}>`);
      continue;
    }

    // Blockquote
    const quoteMatch = trimmed.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      flushParagraph();
      closeList();
      const content = renderInlineMarkdown(escapeHtml(quoteMatch[1]));
      html.push(`<blockquote><p>${content}</p></blockquote>`);
      continue;
    }

    // Unordered list item (- or *)
    const ulMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (ulMatch) {
      flushParagraph();
      if (listType !== 'ul') {
        closeList();
        listType = 'ul';
        html.push('<ul>');
      }
      html.push(`<li>${renderInlineMarkdown(escapeHtml(ulMatch[1]))}</li>`);
      continue;
    }

    // Ordered list item (1. , 2. , ...)
    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      flushParagraph();
      if (listType !== 'ol') {
        closeList();
        listType = 'ol';
        html.push('<ol>');
      }
      html.push(`<li>${renderInlineMarkdown(escapeHtml(olMatch[1]))}</li>`);
      continue;
    }

    // Regular paragraph line
    closeList();
    paragraphLines.push(trimmed);
  }

  if (inCodeBlock) {
    html.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }
  flushParagraph();
  closeList();

  return html.join('\n');
}

// ---------------------------------------------------------------------------
// 10. URL Hash State
// ---------------------------------------------------------------------------

/**
 * Parse `window.location.hash` key=value pairs into a plain object.
 * Example: `#scene=20251003&layer=ppr_log10` -> `{ scene: '20251003', layer: 'ppr_log10' }`.
 *
 * @returns {Record<string, string>}
 */
export function getHashState() {
  const result = {};
  if (typeof window === 'undefined' || !window.location) {
    return result;
  }

  const raw = window.location.hash || '';
  const stripped = raw.startsWith('#') ? raw.slice(1) : raw;
  if (!stripped) {
    return result;
  }

  const parts = stripped.split('&');
  for (const part of parts) {
    if (!part) continue;
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) {
      const key = decodeURIComponent(part.replace(/\+/g, ' '));
      if (key) result[key] = '';
    } else {
      const key = decodeURIComponent(part.slice(0, eqIdx).replace(/\+/g, ' '));
      const val = decodeURIComponent(part.slice(eqIdx + 1).replace(/\+/g, ' '));
      if (key) result[key] = val;
    }
  }

  return result;
}

/**
 * Write an object of key=value pairs to `window.location.hash`.
 * Keys with `null`, `undefined`, or `''` values are omitted.
 * Uses `history.replaceState` by default so interactive controls (e.g. sliders)
 * do not flood browser history.
 *
 * @param {Record<string, string | number | boolean | null | undefined>} obj
 * @param {{ replace?: boolean }} [options]
 */
export function setHashState(obj, options = {}) {
  if (typeof window === 'undefined' || !window.location) {
    return;
  }

  const { replace = true } = options;
  const pairs = [];
  if (obj && typeof obj === 'object') {
    for (const [key, val] of Object.entries(obj)) {
      if (val === null || val === undefined || val === '') continue;
      pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(val))}`);
    }
  }

  const nextHash = pairs.length > 0 ? `#${pairs.join('&')}` : '';
  if (window.location.hash === nextHash) {
    return;
  }

  if (replace && typeof window.history?.replaceState === 'function') {
    const base = window.location.pathname + window.location.search;
    window.history.replaceState(null, '', base + nextHash);
  } else {
    window.location.hash = nextHash;
  }
}

/**
 * Merge partial key=value updates into the current URL hash state.
 *
 * @param {Record<string, string | number | boolean | null | undefined>} partial
 * @param {{ replace?: boolean }} [options]
 */
export function updateHashState(partial, options = {}) {
  const current = getHashState();
  setHashState({ ...current, ...partial }, options);
}

// ---------------------------------------------------------------------------
// Formatting Utilities
// ---------------------------------------------------------------------------

/**
 * Format a numeric value cleanly for tabular display, returning `"—"` for non-finite values.
 *
 * @param {number} value
 * @param {number} [decimals=3]
 * @returns {string}
 */
export function formatNumber(value, decimals = 3) {
  if (!Number.isFinite(value)) return '—';
  return Number(value).toFixed(decimals);
}

/**
 * Format `{ lat, lon }` coordinates for display, strictly returning `"Unverified georeferencing"`
 * when `latLon` is `null` or `scene.georef_ok !== true`.
 *
 * @param {{ lat: number, lon: number } | null} latLon
 * @param {object} [scene]
 * @returns {string}
 */
export function formatLatLon(latLon, scene) {
  if (scene && scene.georef_ok !== true) {
    return 'Unverified georeferencing';
  }
  if (!latLon || !Number.isFinite(latLon.lat) || !Number.isFinite(latLon.lon)) {
    return '—';
  }
  const latStr = `${Math.abs(latLon.lat).toFixed(3)}° ${latLon.lat >= 0 ? 'N' : 'S'}`;
  const lonStr = `${Math.abs(latLon.lon).toFixed(3)}° ${latLon.lon >= 0 ? 'E' : 'W'}`;
  return `${latStr}, ${lonStr}`;
}
