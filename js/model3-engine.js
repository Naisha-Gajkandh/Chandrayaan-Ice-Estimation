// Model 3 engine: native Step 03C ranking helpers plus partial supplied-data terrain screening.
export const DATA_DIR = '../web_assets/model3/';
export const FILES = {
  all: 'all_400_tiles_native_terrain_scores.csv',
  ranked: 'native_terrain_ranked_candidates.csv'
};
export const EXPLORATORY_FILE = 'model2_100m_ranked_assessment_tiles.csv';
export const REQUIRED_ALL = ['tile_id','tile_row','tile_col','projected_x_m','projected_y_m','resource_eligible',
  'resource_support_fraction','resource_score','native_slope_score','native_roughness_score','native_relief_score',
  'native_slope_p95_deg','native_roughness_p95_m','native_relief_p95_p05_m'];
export const REQUIRED_EXPLORATORY = ['exploratory_rank','tile_id','center_x_projected_m','center_y_projected_m',
  'candidate_support_fraction','mean_ppr_proxy','mean_slope_degrees','mean_roughness','ppr_score','slope_score',
  'roughness_score','exploratory_score'];
export const BASELINE = { r: 0.5, s: 0.5 / 3, o: 0.5 / 3, l: 0.5 / 3 }; // 0.5*resource + 0.5*mean(slope,rough,relief)
export const PRESETS = {
  baseline: { label: 'Baseline (balanced 50/50)', w: { ...BASELINE } },
  resource: { label: 'Resource priority (70/30)', w: { r: 0.7, s: 0.1, o: 0.1, l: 0.1 } },
  terrain: { label: 'Terrain priority (30/70)', w: { r: 0.3, s: 0.7 / 3, o: 0.7 / 3, l: 0.7 / 3 } }
};

export function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f.length || row.length) { row.push(f); rows.push(row); }
  const head = rows.shift().map(h => h.trim().replace(/^\uFEFF/, ''));
  return rows.filter(r => r.length === head.length).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

export async function loadExploratoryData(dir = DATA_DIR) {
  const out = { ok: false, errors: [], tiles: [], sourceFile: EXPLORATORY_FILE, scoreValidation: null };
  let response;
  try {
    response = await fetch(dir + EXPLORATORY_FILE);
  } catch (error) {
    out.errors.push(`Could not load ${EXPLORATORY_FILE}: ${error.message}`);
    return out;
  }
  if (!response.ok) {
    out.errors.push(`${EXPLORATORY_FILE} not found at ${dir} (HTTP ${response.status})`);
    return out;
  }

  const rows = parseCSV(await response.text());
  if (!rows.length) {
    out.errors.push(`${EXPLORATORY_FILE} contains no candidate rows.`);
    return out;
  }
  const missingColumns = REQUIRED_EXPLORATORY.filter(column => !(column in rows[0]));
  if (missingColumns.length) {
    out.errors.push(`${EXPLORATORY_FILE} is missing columns: ${missingColumns.join(', ')}`);
    return out;
  }

  const numericColumns = REQUIRED_EXPLORATORY.filter(column => column !== 'tile_id');
  for (let i = 0; i < rows.length; i++) {
    for (const column of numericColumns) {
      const raw = String(rows[i][column] ?? '').trim();
      const value = Number(raw);
      if (!raw || !Number.isFinite(value)) {
        out.errors.push(`Row ${i + 2} has a missing or invalid ${column}.`);
        return out;
      }
      rows[i][column] = value;
    }
    if (!String(rows[i].tile_id ?? '').trim()) {
      out.errors.push(`Row ${i + 2} has no tile_id.`);
      return out;
    }
  }

  const ids = rows.map(row => row.tile_id);
  if (new Set(ids).size !== ids.length) {
    out.errors.push(`${EXPLORATORY_FILE} contains duplicate tile_id values.`);
    return out;
  }

  const tiles = rows.map(row => ({
    ...row,
    source_rank: row.exploratory_rank,
    score: row.exploratory_score
  }));
  const maxScoreDifference = Math.max(...tiles.map(tile =>
    Math.abs(tile.exploratory_score - (tile.ppr_score + tile.slope_score + tile.roughness_score) / 3)
  ));
  out.tiles = tiles;
  out.scoreValidation = { checked: true, maxScoreDifference, ok: maxScoreDifference <= 1e-5 };
  if (!out.scoreValidation.ok) {
    out.errors.push(`The exploratory_score does not match the mean of its three component scores (maximum difference ${maxScoreDifference}).`);
    return out;
  }
  out.ok = true;
  return out;
}

export function percentile(values, percent) {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new RangeError('Percentile must be between 0 and 100.');
  }
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) throw new Error('Cannot calculate a percentile from an empty value set.');
  const position = (sorted.length - 1) * percent / 100;
  const lower = Math.floor(position), upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

export function assessTerrain(tiles, {
  maxSlopeDeg = 8,
  maxRoughnessM = 2.1158769130706787,
  slopeWeight = 0.5
} = {}) {
  if (!Number.isFinite(maxSlopeDeg) || maxSlopeDeg <= 0) throw new RangeError('Maximum slope must be greater than zero.');
  if (!Number.isFinite(maxRoughnessM) || maxRoughnessM <= 0) throw new RangeError('Maximum roughness must be greater than zero.');
  if (!Number.isFinite(slopeWeight) || slopeWeight < 0 || slopeWeight > 1) throw new RangeError('Slope weight must be between zero and one.');

  const roughnessWeight = 1 - slopeWeight;
  const all = tiles.map(tile => {
    const slopeSuitability = Math.max(0, Math.min(1, 1 - tile.mean_slope_degrees / maxSlopeDeg));
    const roughnessSuitability = Math.max(0, Math.min(1, 1 - tile.mean_roughness / maxRoughnessM));
    const slopeContribution = slopeWeight * slopeSuitability;
    const roughnessContribution = roughnessWeight * roughnessSuitability;
    const rejectionReasons = [];
    if (tile.mean_slope_degrees > maxSlopeDeg) rejectionReasons.push(`mean slope exceeds ${maxSlopeDeg.toFixed(2)}°`);
    if (tile.mean_roughness > maxRoughnessM) rejectionReasons.push(`mean roughness exceeds ${maxRoughnessM.toFixed(3)} m`);
    return {
      ...tile,
      slope_suitability_score: slopeSuitability,
      roughness_suitability_score: roughnessSuitability,
      slope_weight: slopeWeight,
      roughness_weight: roughnessWeight,
      slope_contribution: slopeContribution,
      roughness_contribution: roughnessContribution,
      terrain_suitability_score: slopeContribution + roughnessContribution,
      eligible: rejectionReasons.length === 0,
      rejection_reasons: rejectionReasons,
      missing_components: ['relief', 'terrain_data_coverage']
    };
  });

  const eligible = all.filter(tile => tile.eligible).sort((a, b) =>
    b.terrain_suitability_score - a.terrain_suitability_score ||
    a.source_rank - b.source_rank ||
    a.tile_id.localeCompare(b.tile_id)
  );
  eligible.forEach((tile, index) => { tile.rank = index + 1; });
  const byId = new Map(eligible.map(tile => [tile.tile_id, tile]));
  const rows = all
    .map(tile => byId.get(tile.tile_id) || { ...tile, rank: null })
    .sort((a, b) => {
      if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
      if (a.eligible && a.rank !== b.rank) return a.rank - b.rank;
      return a.source_rank - b.source_rank;
    });

  return {
    rows,
    eligible,
    rejected: rows.filter(tile => !tile.eligible),
    total: rows.length,
    eligibleCount: eligible.length,
    rejectedCount: rows.length - eligible.length,
    incompleteCount: rows.length,
    weights: { slope: slopeWeight, roughness: roughnessWeight },
    formula: 'partial terrain score = w_slope * clamp(1 - mean_slope / max_slope, 0, 1) + w_roughness * clamp(1 - mean_roughness / max_roughness, 0, 1)'
  };
}

export function terrainContributions(tile) {
  const components = [
    { key: 'slope', name: 'Slope', rawValue: tile.mean_slope_degrees, rawUnit: 'degrees', score: tile.slope_suitability_score, weight: tile.slope_weight, contribution: tile.slope_contribution },
    { key: 'roughness', name: 'Roughness', rawValue: tile.mean_roughness, rawUnit: 'm (notebook convention; CSV omits units)', score: tile.roughness_suitability_score, weight: tile.roughness_weight, contribution: tile.roughness_contribution }
  ];
  const total = components.reduce((sum, component) => sum + component.contribution, 0);
  return components.map(component => ({
    ...component,
    percentage: total > 0 ? component.contribution / total * 100 : 0
  }));
}

export function explainTerrain(tile, assessment) {
  if (!tile.eligible) return `${tile.tile_id} is rejected by the available thresholds: ${tile.rejection_reasons.join('; ')}. Relief and terrain-data coverage are also missing from the source CSV.`;
  const pool = assessment.eligible;
  const slopeMean = pool.reduce((sum, item) => sum + item.mean_slope_degrees, 0) / pool.length;
  const roughnessMean = pool.reduce((sum, item) => sum + item.mean_roughness, 0) / pool.length;
  const slopeComparison = tile.mean_slope_degrees <= slopeMean ? 'at or below' : 'above';
  const roughnessComparison = tile.mean_roughness <= roughnessMean ? 'at or below' : 'above';
  const placement = tile.rank === 1 ? 'is the highest-ranked candidate' : `ranks ${tile.rank}`;
  return `${tile.tile_id} ${placement} among ${pool.length} tiles passing the available limits. Its mean slope (${tile.mean_slope_degrees.toFixed(2)}°) is ${slopeComparison} the eligible-group mean (${slopeMean.toFixed(2)}°), and its mean roughness (${tile.mean_roughness.toFixed(3)} m) is ${roughnessComparison} the eligible-group mean (${roughnessMean.toFixed(3)} m). This is a partial relative terrain score; relief and terrain-data coverage are unavailable.`;
}

const terrainColors = { slope: '#9da8b0', roughness: '#b49a68' };
export function drawTerrainMap(canvas, rows, onPick, selectedId) {
  const { g, w, h } = setup(canvas);
  if (!rows.length) return;
  const xs = rows.map(tile => tile.center_x_projected_m);
  const ys = rows.map(tile => tile.center_y_projected_m);
  const x0 = Math.min(...xs) - 50, x1 = Math.max(...xs) + 50;
  const y0 = Math.min(...ys) - 50, y1 = Math.max(...ys) + 50;
  const scale = Math.min((w - 24) / (x1 - x0), (h - 24) / (y1 - y0));
  const ox = (w - scale * (x1 - x0)) / 2, oy = (h - scale * (y1 - y0)) / 2;
  const px = x => ox + (x - x0) * scale, py = y => oy + (y1 - y) * scale;
  const maxScore = Math.max(...rows.filter(tile => tile.eligible).map(tile => tile.terrain_suitability_score), 1e-9);
  const side = Math.max(2, 100 * scale), hitTargets = [];

  rows.forEach(tile => {
    const x = px(tile.center_x_projected_m), y = py(tile.center_y_projected_m);
    if (tile.eligible) {
      const fraction = tile.terrain_suitability_score / maxScore;
      g.fillStyle = `rgba(${Math.round(85 + 95 * fraction)},${Math.round(103 + 51 * fraction)},${Math.round(125 - 21 * fraction)},${0.4 + 0.6 * fraction})`;
    } else {
      g.fillStyle = 'rgba(85,103,125,0.2)';
    }
    g.fillRect(x - side / 2, y - side / 2, side, side);
    if (tile.tile_id === selectedId) {
      g.strokeStyle = '#f1f0e9'; g.lineWidth = 2;
      g.strokeRect(x - side / 2, y - side / 2, side, side);
    }
    if (tile.eligible && tile.rank <= 5 && side > 14) {
      g.fillStyle = '#101820'; g.font = '600 10px Inter,sans-serif';
      g.textAlign = 'center'; g.fillText(tile.rank, x, y + 3);
    }
    hitTargets.push({ id: tile.tile_id, x, y, side });
  });

  canvas.onclick = event => {
    if (!onPick) return;
    const bounds = canvas.getBoundingClientRect();
    const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
    const target = hitTargets.find(item => Math.abs(x - item.x) <= item.side / 2 && Math.abs(y - item.y) <= item.side / 2);
    if (target) onPick(target.id);
  };
}

export function drawTerrainBars(canvas, eligible, count = 10) {
  const { g, w, h } = setup(canvas);
  const top = eligible.slice(0, count);
  if (!top.length) return;
  const left = 78, barHeight = (h - 24) / top.length;
  const maxScore = Math.max(...top.map(tile => tile.terrain_suitability_score)) || 1;
  g.font = '11px Inter,sans-serif'; g.textBaseline = 'middle';
  top.forEach((tile, index) => {
    const y = 8 + index * barHeight;
    g.fillStyle = '#9da8b0'; g.textAlign = 'right';
    g.fillText(tile.tile_id, left - 6, y + barHeight / 2);
    let x = left;
    for (const component of ['slope', 'roughness']) {
      const contribution = tile[`${component}_contribution`];
      const width = contribution / maxScore * (w - left - 55);
      g.fillStyle = terrainColors[component];
      g.fillRect(x, y + 2, width, barHeight - 5);
      x += width;
    }
    g.fillStyle = '#f1f0e9'; g.textAlign = 'left';
    g.fillText(tile.terrain_suitability_score.toFixed(3), x + 5, y + barHeight / 2);
  });
}

export function toTerrainCSV(assessment, settings) {
  const columns = [
    'rank', 'tile_id', 'center_x_projected_m', 'center_y_projected_m',
    'mean_slope_degrees', 'mean_roughness', 'candidate_support_fraction', 'mean_ppr_proxy',
    'slope_suitability_score', 'roughness_suitability_score', 'slope_weight', 'roughness_weight',
    'slope_contribution', 'roughness_contribution', 'terrain_suitability_score',
    'eligible_by_available_limits', 'rejection_reasons', 'missing_components',
    'applied_max_slope_deg', 'applied_max_roughness_m',
    'relief_filter_applied', 'terrain_coverage_filter_applied', 'ice_distance_filter_applied', 'search_radius_filter_applied'
  ];
  const quote = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
  return [
    columns.map(quote).join(','),
    ...assessment.rows.map(tile => columns.map(column => {
      const value = column === 'rank' ? tile.rank ?? ''
        : column === 'eligible_by_available_limits' ? tile.eligible
        : column === 'rejection_reasons' || column === 'missing_components' ? tile[column].join('; ')
        : column === 'applied_max_slope_deg' ? settings.maxSlopeDeg
        : column === 'applied_max_roughness_m' ? settings.maxRoughnessM
        : ['relief_filter_applied', 'terrain_coverage_filter_applied', 'ice_distance_filter_applied', 'search_radius_filter_applied'].includes(column) ? false
        : tile[column];
      return quote(value);
    }).join(','))
  ].join('\n');
}

export function toTerrainJSON(assessment, settings) {
  return JSON.stringify({
    source_file: EXPLORATORY_FILE,
    model: 'Independent partial terrain screening using supplied tile means',
    formula: assessment.formula,
    normalization: 'Each available suitability component is clamp(1 - measured_value / user_threshold, 0, 1). The active slope and roughness weights sum to one.',
    assumptions: ['Linear threshold normalization is a configurable screening assumption, not a validated lunar landing-performance model.', 'Source CSV contains mean slope and mean roughness only; it has no relief or terrain-data coverage fields.', 'The 121 supplied tiles are incomplete spatial coverage; no values are invented for absent tiles.'],
    settings,
    unavailable_filters: ['relief', 'terrain data coverage', 'Model 1 ice distance', 'search radius', 'hazard classification'],
    candidates: assessment.rows
  }, null, 2);
}

export async function loadData(dir = DATA_DIR) {
  const out = { ok: false, errors: [], tiles: [], baselineRanks: null };
  const get = async name => {
    const res = await fetch(dir + name);
    if (!res.ok) throw new Error(`${name} not found at ${dir} (HTTP ${res.status})`);
    return parseCSV(await res.text());
  };
  let all, ranked;
  try { all = await get(FILES.all); } catch (e) { out.errors.push(e.message); return out; }
  const miss = REQUIRED_ALL.filter(c => !(c in (all[0] || {})));
  if (miss.length) { out.errors.push(`${FILES.all} is missing columns: ${miss.join(', ')}`); return out; }
  out.tiles = all.map(r => {
    const t = { ...r };
    ['tile_row','tile_col','projected_x_m','projected_y_m','resource_support_fraction','resource_score',
     'native_slope_score','native_roughness_score','native_relief_score','native_slope_p95_deg',
     'native_roughness_p95_m','native_relief_p95_p05_m'].forEach(k => t[k] = Number(r[k]));
    t.eligible = /^true$/i.test(String(r.resource_eligible).trim());
    return t;
  });
  try {
    ranked = await get(FILES.ranked);
    out.baselineRanks = Object.fromEntries(ranked.map(r => [r.tile_id, Number(r.native_rank)]));
    out.rankedRows = ranked;
  } catch (e) { out.errors.push(e.message + ' — baseline cannot be verified against the notebook.'); }
  out.ok = true; return out;
}

export function normalise(w) {
  const s = w.r + w.s + w.o + w.l;
  return s > 0 ? { r: w.r / s, s: w.s / s, o: w.o / s, l: w.l / s } : null;
}

// Returns eligible tiles with score, rank (method='min', as in the notebook), and component contributions.
export function rank(tiles, w) {
  const n = normalise(w); if (!n) return [];
  const rows = tiles.filter(t => t.eligible).map(t => {
    const c = { r: n.r * t.resource_score, s: n.s * t.native_slope_score, o: n.o * t.native_roughness_score, l: n.l * t.native_relief_score };
    // At baseline weights use the notebook's exact arithmetic (0.5*resource + 0.5*mean of terrain scores) so float-level ties resolve identically.
    const isBase = ['r','s','o','l'].every(k => Math.abs(n[k] - BASELINE[k]) < 1e-12);
    const score = isBase ? 0.5 * t.resource_score + 0.5 * ((t.native_slope_score + t.native_roughness_score + t.native_relief_score) / 3) : c.r + c.s + c.o + c.l;
    return { ...t, contrib: c, score };
  });
  rows.sort((a, b) => b.score - a.score || (a.tile_id < b.tile_id ? -1 : 1));
  rows.forEach((t, i) => { t.rank = 1 + rows.filter(u => u.score > t.score).length; t.order = i + 1; });
  return rows;
}

export function verifyBaseline(tiles, baselineRanks) {
  if (!baselineRanks) return { checked: false };
  const r = rank(tiles, BASELINE);
  const bad = r.filter(t => baselineRanks[t.tile_id] !== t.rank);
  return { checked: true, total: r.length, mismatches: bad.length, notInNotebook: r.filter(t => !(t.tile_id in baselineRanks)).length, ok: bad.length === 0 };
}

export function explain(top, second, w) {
  const n = normalise(w); const names = { r: 'resource support', s: 'slope', o: 'roughness', l: 'relief' };
  const parts = Object.keys(names).map(k => ({ k, name: names[k], v: top.contrib[k], d: second ? top.contrib[k] - second.contrib[k] : 0, w: n[k] }));
  const lead = [...parts].sort((a, b) => b.v - a.v)[0];
  let txt = `${top.tile_id} ranks first with a weighted score of ${top.score.toFixed(4)}. Its largest contribution is ${lead.name} (${lead.v.toFixed(4)} of the total, weight ${(lead.w * 100).toFixed(1)}%).`;
  if (second) {
    const gain = [...parts].sort((a, b) => b.d - a.d)[0];
    txt += ` Over ${second.tile_id} (score ${second.score.toFixed(4)}), the biggest advantage is ${gain.name} (${gain.d >= 0 ? '+' : ''}${gain.d.toFixed(4)}).`;
  }
  return { text: txt + ' This is a relative ranking within this ROI, not a landing-safety probability.', parts };
}

const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#9da8b0';
function setup(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = h * dpr; const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h); return { g, w, h };
}
// Map in projected metres (relative layout; no lat/lon is claimed). Eligible tiles coloured by score, ineligible dimmed.
export function drawMap(canvas, tiles, ranked, onPick, selectedId) {
  const { g, w, h } = setup(canvas); if (!tiles.length) return;
  const xs = tiles.map(t => t.projected_x_m), ys = tiles.map(t => t.projected_y_m);
  const x0 = Math.min(...xs) - 50, x1 = Math.max(...xs) + 50, y0 = Math.min(...ys) - 50, y1 = Math.max(...ys) + 50;
  const k = Math.min((w - 20) / (x1 - x0), (h - 20) / (y1 - y0)), ox = (w - k * (x1 - x0)) / 2, oy = (h - k * (y1 - y0)) / 2;
  const px = x => ox + (x - x0) * k, py = y => oy + (y1 - y) * k;
  const byId = Object.fromEntries(ranked.map(t => [t.tile_id, t]));
  const smin = Math.min(...ranked.map(t => t.score), 0), smax = Math.max(...ranked.map(t => t.score), 1e-9);
  const hit = [];
  tiles.forEach(t => {
    const r = byId[t.tile_id], s = 100 * k;
    if (r) { const f = (r.score - smin) / (smax - smin || 1); g.fillStyle = `rgba(${Math.round(85 + 95 * f)},${Math.round(103 + 51 * f)},${Math.round(125 - 21 * f)},${0.35 + 0.65 * f})`; }
    else g.fillStyle = 'rgba(85,103,125,0.12)';
    g.fillRect(px(t.projected_x_m) - s / 2, py(t.projected_y_m) - s / 2, s, s);
    if (t.tile_id === selectedId) { g.strokeStyle = '#f1f0e9'; g.lineWidth = 2; g.strokeRect(px(t.projected_x_m) - s / 2, py(t.projected_y_m) - s / 2, s, s); }
    if (r && r.rank <= 5 && s > 14) { g.fillStyle = '#101820'; g.font = '600 10px Inter,sans-serif'; g.textAlign = 'center'; g.fillText(r.rank, px(t.projected_x_m), py(t.projected_y_m) + 3); }
    if (r) hit.push({ id: t.tile_id, x: px(t.projected_x_m), y: py(t.projected_y_m), s });
  });
  canvas.onclick = e => { if (!onPick) return; const b = canvas.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top;
    const m = hit.find(p => Math.abs(mx - p.x) <= p.s / 2 && Math.abs(my - p.y) <= p.s / 2); if (m) onPick(m.id); };
}
// Horizontal bars: stacked component contributions for the top N (or baseline-vs-current rank when base given).
export function drawBars(canvas, ranked, n = 10, base = null) {
  const { g, w, h } = setup(canvas); const top = ranked.slice(0, n); if (!top.length) return;
  const colors = { r: '#b49a68', s: '#9da8b0', o: '#55677d', l: '#d5e2e4' }, lm = 78, rm = base ? 70 : 12, bh = (h - 26) / top.length;
  const mx = Math.max(...top.map(t => t.score)) || 1; g.font = '11px Inter,sans-serif'; g.textBaseline = 'middle';
  top.forEach((t, i) => {
    const y = 10 + i * bh; let x = lm; g.fillStyle = '#9da8b0'; g.textAlign = 'right'; g.fillText(t.tile_id, lm - 6, y + bh / 2 - 2);
    ['r', 's', 'o', 'l'].forEach(c => { const wd = (t.contrib[c] / mx) * (w - lm - rm); g.fillStyle = colors[c]; g.fillRect(x, y + 2, wd, bh - 6); x += wd; });
    if (base) { const b = base[t.tile_id]; const d = b ? b - t.rank : null; g.fillStyle = '#f1f0e9'; g.textAlign = 'left';
      g.fillText(`#${t.rank} (was ${b ?? '–'}${d ? (d > 0 ? ' ▲' + d : ' ▼' + -d) : ''})`, x + 6, y + bh / 2 - 2); }
  });
}

export function toCSV(ranked, base) {
  const cols = ['rank','baseline_rank','tile_id','score','resource_support_fraction','native_slope_p95_deg','native_roughness_p95_m','native_relief_p95_p05_m','projected_x_m','projected_y_m'];
  return [cols.join(','), ...ranked.map(t => cols.map(c => c === 'baseline_rank' ? (base[t.tile_id] ?? '') : t[c]).join(','))].join('\n');
}
export function toJSON(ranked, w, base) {
  return JSON.stringify({ model: 'Model 3 — Landing-Site Assessment (notebook: Model 2, Step 03C native terrain ranking)',
    note: 'Hypothetical assessment weights; relative ranking, not landing-safety probability; Model 1 proxy, not confirmed ice.',
    weights_normalised: normalise(w), formula: 'score = wR*resource_score + wS*slope_score + wO*roughness_score + wL*relief_score',
    candidates: ranked.map(t => ({ rank: t.rank, baseline_rank: base[t.tile_id] ?? null, tile_id: t.tile_id, score: t.score, components: t.contrib })) }, null, 2);
}
export function download(name, text, type) {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type }));
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 0);
}