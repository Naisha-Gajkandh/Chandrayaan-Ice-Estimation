/**
 * DFSAR Preprocessing & Scene Explorer module.
 * Powers pages/preprocessing.html tabs:
 *   #overview, #scenes, #patches, #calculator, #quality, #fixes, #bands
 */

import { initPage, showPageError } from './nav.js';
import {
  assetUrl,
  fetchJson,
  fetchText,
  loadScenes,
  loadManifest,
  loadGrid,
  loadPatches,
  cellToMetres,
  metresToLatLon,
  getSceneDateTime,
  formatSceneLabel,
  computeValidBounds,
  getHistogram,
  histogramShare,
  interpolateGeLayers,
  colourRampBackscatter,
  colourRampRatio,
  colourRampNPD,
  colourRampThreshold,
  getRampForLayer,
  LAYER_SPECS,
  renderMarkdown,
  getHashState,
  updateHashState,
} from './data.js';

const VALID_TABS = ['overview', 'scenes', 'patches', 'calculator', 'quality', 'fixes', 'bands'];
const TEST_SCENE_ID = 'ch2_sar_ncxl_20251003t123305739';

const state = {
  scenes: [],
  audits: [],
  integrity: null,
  labelDiag: [],
  bandDef: null,
  fixes: [],
  pkgSummary: null,
  activeTab: 'overview',
  // Overview
  overviewSceneId: TEST_SCENE_ID,
  overviewStage: 'input',
  overviewComparePos: 50,
  // Scenes explorer
  scene: null,
  manifest: null,
  modelManifest: null,
  activeLayer: 'lh',
  compareMode: false,
  compareLayer: 'lv',
  swipePos: 0.5,
  threshold: 1.59,
  opacity: 1.0,
  toolMode: 'pan', // 'pan' | 'rect' | 'ruler'
  grids: new Map(), // `${sceneId}:${layerName}` -> Float32Array
  geInterpGrid: null,
  validBounds: null,
  view: { scale: 1, tx: 0, ty: 0 },
  drag: { active: false, startX: 0, startY: 0, origTx: 0, origTy: 0 },
  toolStart: null,
  toolEnd: null,
  offscreenMain: document.createElement('canvas'),
  offscreenCompare: document.createElement('canvas'),
  offscreenOverlay: document.createElement('canvas'),
  // Patches
  patchesSceneId: TEST_SCENE_ID,
  patchesPkg: null,
  patchChannel: 2,
  patchOrder: [],
  selectedPatchIdx: -1,
  patchThreshold: 1.59,
  // Audit filter
  auditFilter: 'ALL',
};

// ---------------------------------------------------------------------------
// Tab & Hash Management
// ---------------------------------------------------------------------------

function parseInitialHash() {
  const raw = (window.location.hash || '').replace(/^#/, '');
  if (!raw) return;
  const parts = raw.split('&');
  const first = parts[0];
  if (first && !first.includes('=') && VALID_TABS.includes(first)) {
    state.activeTab = first;
  } else {
    // Legacy explorer deep-links (#scene=...&layer=...) jump straight to scenes tab
    const hashObj = getHashState();
    if (hashObj.tab && VALID_TABS.includes(hashObj.tab)) {
      state.activeTab = hashObj.tab;
    } else if (hashObj.scene || hashObj.layer || hashObj.thr || hashObj.threshold) {
      state.activeTab = 'scenes';
    }
  }
  const hashObj = getHashState();
  if (hashObj.scene) {
    state._requestedScene = hashObj.scene;
  }
  if (hashObj.layer) {
    state.activeLayer = hashObj.layer;
  }
  const thrVal = parseFloat(hashObj.thr || hashObj.threshold);
  if (Number.isFinite(thrVal) && thrVal >= 0.8 && thrVal <= 3.0) {
    state.threshold = thrVal;
  }
}

function syncHash() {
  const parts = [state.activeTab];
  if (state.activeTab === 'scenes' && state.scene) {
    parts.push(`scene=${encodeURIComponent(state.scene.id)}`);
    parts.push(`layer=${encodeURIComponent(state.activeLayer)}`);
    parts.push(`thr=${state.threshold.toFixed(2)}`);
  }
  const next = '#' + parts.join('&');
  if (window.location.hash !== next) {
    history.replaceState(null, '', window.location.pathname + window.location.search + next);
  }
}

function activateTab(tabId) {
  if (!VALID_TABS.includes(tabId)) tabId = 'overview';
  state.activeTab = tabId;

  document.querySelectorAll('.pp-tab-btn').forEach((btn) => {
    const isActive = btn.dataset.tab === tabId;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  });
  document.querySelectorAll('.pp-panel').forEach((panel) => {
    panel.hidden = panel.id !== `panel-${tabId}`;
  });

  syncHash();

  if (tabId === 'scenes') {
    if (!state.scene && state.scenes.length > 0) {
      const target =
        state.scenes.find((s) => s.id === state._requestedScene || s.short === state._requestedScene) ||
        state.scenes.find((s) => s.id === TEST_SCENE_ID) ||
        state.scenes[0];
      selectExplorerScene(target);
    } else {
      requestAnimationFrame(() => {
        fitValidView();
        redrawExplorer();
      });
    }
  } else if (tabId === 'patches') {
    if (!state.patchesPkg && state.scenes.length > 0) {
      loadPatchesTab(state.patchesSceneId);
    }
  } else if (tabId === 'overview') {
    renderOverviewStage();
  }
}

// ---------------------------------------------------------------------------
// Helper UI Formatting
// ---------------------------------------------------------------------------

function makeSceneBadgesHtml(s) {
  const roleCls =
    s.role === 'test'
      ? 'badge-role-test'
      : s.role === 'validation'
      ? 'badge-role-validation'
      : s.role.includes('excluded')
      ? 'badge-role-excluded'
      : 'badge-role-train';
  const bandCls = s.band === 'S' ? 'badge-status-warn' : 'badge-band';
  const georefHtml = s.georef_ok
    ? '<span class="badge badge-georef-ok">georef verified</span>'
    : '<span class="badge badge-unverified">georeference unverified</span>';

  return `
    <span class="badge ${bandCls}">${s.band}-band (${s.pixel_m} m)</span>
    <span class="badge ${roleCls}">${s.role}</span>
    ${georefHtml}
  `;
}

// ---------------------------------------------------------------------------
// 1. OVERVIEW TAB (5-stage clickable pipeline + Lee filter before/after + processing_record)
// ---------------------------------------------------------------------------

const PIPELINE_STAGES = [
  {
    id: 'input',
    num: 1,
    title: 'Input data',
    short: 'LH & LV channels',
    formula: 'Level-1 / Level-2 amplitude products (LH, LV, MA validity, IN incidence, XML metadata)',
    desc: 'Six L-band (~4 m) and one S-band (~25 m) south polar DFSAR acquisitions verified against PDS4 XML checksums (42/42 files). Input channels are amplitude DN without complex Stokes phase.',
    params: [
      'Channels: LH amplitude DN, LV amplitude DN, MA validity mask (0 invalid, 16 partial, 128 fully valid), IN incidence angle (deg, unmodified), and PDS4 XML calibration metadata.',
      'Amplitude-only limitation: absence of phase / Stokes S2–S3 prevents computing true CPR or DOP.',
      'Calibration constant is read directly from each acquisition XML (70.308868 dB); no silent fallback.',
    ],
  },
  {
    id: 'valid',
    num: 2,
    title: 'Validity masking',
    short: 'Unobserved / partial / valid',
    formula: 'valid_signal = (LH_DN > 0) AND (LV_DN > 0);   label_valid = (MA == 128) AND finite(bands 1–4)',
    desc: 'Separates fully observed ground pixels (MA = 128) from partially observed borders (MA = 16) and unobserved fill (MA = 0). Unobserved pixels remain NaN rather than becoming false zero-ice labels.',
    params: [
      'Signal validity checks DN > 0 across both LH and LV rasters; zero-fill borders remain NaN.',
      'MA = 128 pixels enter label/patch supervision; MA = 16 partial pixels and MA = 0 fill are excluded (-1 in labels).',
      'Audit verifies output_valid == input_valid for every acquisition (validity preserved = 100%).',
    ],
  },
  {
    id: 'lee',
    num: 3,
    title: 'Lee filtering',
    short: '5x5 linear-power despeckling',
    formula: 'P = DN^2;  W = var_local / (var_local + var_noise);  P_filt = mean_local + W * (P - mean_local)',
    desc: 'Validity-aware 5 × 5 Lee speckle filter applied in the linear power domain (DN²) using one global noise variance per acquisition/polarisation (10th percentile of local variance).',
    params: [
      'Window: 5 × 5 pixels in linear power (P = DN²), reflection boundary mode, processed in 2048 px tiles with an 8 px halo to prevent tile-seam artifacts.',
      'Global noise variance: 10th percentile of finite local variances computed across the scene (fixed across all tiles).',
      'Safety fallback: if filtered power <= 0 at a valid pixel, unfiltered linear power is kept and logged under lee_fallback_lh / lee_fallback_lv.',
    ],
  },
  {
    id: 'indices',
    num: 4,
    title: 'Radar indices',
    short: 'PPR & NPD proxies',
    formula: 'Sigma0_dB = 10*log10(P_filt) - K_cal;   PPR = P_LV / P_LH;   NPD = (P_LH - P_LV) / (P_LH + P_LV)',
    desc: 'Calibrated to Sigma0 (dB) via 10*log10(P_filt) - K_cal (70.308868 dB). PPR and NPD act as amplitude-only proxies for CPR and DOP — never direct measurements of confirmed water ice.',
    params: [
      'PPR (Polarisation Power Ratio = LV / LH) replaces circularly transmitted/received CPR.',
      'NPD (Normalised Polarisation Difference) has range [-1, +1] and replaces true Degree of Polarisation (DOP).',
      'Both proxies are stored alongside unmodified IN incidence (Band 5) and MA mask (Band 6) in stack.tif.',
    ],
  },
  {
    id: 'threshold',
    num: 5,
    title: 'Threshold analysis',
    short: 'Per-scene Otsu & 64×64 patches',
    formula: 'proxy_positive = (MA == 128) AND valid AND (PPR > PPR_Otsu_scene)',
    desc: 'Each scene is segmented independently by an Otsu threshold on PPR into proxy-positive (1), proxy-negative (0), or invalid (-1), exported as 64 × 64 px patches (stride 32 px) and 128 m summary grids.',
    params: [
      'L-band patch grid: 64 × 64 px (256 m × 256 m) at stride 32 px (128 m step); kept only if >= 75% of pixels are label-valid.',
      'Total extracted patches: 117,425 L-band patches (across 6 scenes) + 1,335 S-band patches (excluded from Model 1).',
      'Labels encode radar proxy splits only (not confirmed ice); S-band and L-band are never mixed.',
    ],
  },
];

function renderOverviewAcqTable() {
  const tbody = document.getElementById('pp-acq-overview-tbody');
  if (!tbody) return;
  tbody.innerHTML = state.scenes
    .map((s) => {
      const selected = s.id === state.overviewSceneId;
      const roleCls = s.role === 'test'
        ? 'badge-role-test'
        : s.role === 'validation'
        ? 'badge-role-validation'
        : s.role.includes('excluded')
        ? 'badge-role-excluded'
        : 'badge-role-train';
      const geo = s.georef_ok
        ? '<span class="badge badge-georef-ok">Verified</span>'
        : `<span class="badge badge-unverified">Unverified (${s.georef_corner_error_deg?.toFixed(2) ?? '—'}°)</span>`;
      return `
        <tr class="pp-acq-row ${selected ? 'is-selected' : ''}" data-scene-id="${s.id}">
          <td style="font-weight:600">${getSceneDateTime(s)}</td>
          <td>${s.band}-band (${s.pixel_m} m)</td>
          <td class="mono">${s.width.toLocaleString()} × ${s.height.toLocaleString()}</td>
          <td><span class="badge ${roleCls}">${s.role}</span></td>
          <td>${geo}</td>
          <td class="num">${s.threshold_ppr.toFixed(3)}</td>
          <td class="num">${(s.n_patches || 0).toLocaleString()}</td>
          <td>
            <div class="cluster">
              <button type="button" class="btn btn-sm pp-jump-scenes" data-scene="${s.id}" style="padding:2px 8px;min-height:26px">Scenes</button>
              <button type="button" class="btn btn-sm pp-jump-patches" data-scene="${s.id}" style="padding:2px 8px;min-height:26px">Patches</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('tr.pp-acq-row').forEach((tr) => {
    tr.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      state.overviewSceneId = tr.dataset.sceneId;
      const sel = document.getElementById('overview-scene-select');
      if (sel) sel.value = state.overviewSceneId;
      renderOverviewAcqTable();
      renderOverviewStage();
    });
  });

  tbody.querySelectorAll('.pp-jump-scenes').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = state.scenes.find((x) => x.id === btn.dataset.scene);
      if (target) {
        state._requestedScene = target.id;
        state.scene = null;
        activateTab('scenes');
      }
    });
  });

  tbody.querySelectorAll('.pp-jump-patches').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.patchesSceneId = btn.dataset.scene;
      const psel = document.getElementById('pl-scene-select');
      if (psel) psel.value = state.patchesSceneId;
      state.patchesPkg = null;
      activateTab('patches');
    });
  });
}

function initOverviewTab() {
  const stageBar = document.getElementById('pp-pipeline-stages');
  stageBar.innerHTML = PIPELINE_STAGES.map((st) => `
    <button type="button" class="pp-stage-btn ${st.id === state.overviewStage ? 'is-active' : ''}" data-stage="${st.id}">
      <span class="pp-stage-num">Stage ${st.num}</span>
      <strong>${st.title}</strong>
      <span>${st.short}</span>
    </button>
  `).join('');

  stageBar.querySelectorAll('.pp-stage-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.overviewStage = btn.dataset.stage;
      stageBar.querySelectorAll('.pp-stage-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderOverviewStage();
    });
  });

  const sceneSel = document.getElementById('overview-scene-select');
  sceneSel.innerHTML = state.scenes
    .map((s) => `<option value="${s.id}">${formatSceneLabel(s)}</option>`)
    .join('');
  sceneSel.value = state.overviewSceneId;
  sceneSel.addEventListener('change', () => {
    state.overviewSceneId = sceneSel.value;
    renderOverviewAcqTable();
    renderOverviewStage();
  });

  renderOverviewAcqTable();

  // Fetch preprocessing methods markdown
  fetchText('content/preprocessing_methods.md')
    .then((md) => {
      document.getElementById('pp-methods-md').innerHTML = renderMarkdown(md);
    })
    .catch((err) => {
      showPageError('pp-methods-md', 'Could not load preprocessing methods', err, assetUrl('content/preprocessing_methods.md'));
    });

  renderOverviewStage();
}

async function renderOverviewStage() {
  const stage = PIPELINE_STAGES.find((s) => s.id === state.overviewStage) || PIPELINE_STAGES[0];
  const scene = state.scenes.find((s) => s.id === state.overviewSceneId) || state.scenes[0];
  if (!scene) return;

  const titleEl = document.getElementById('pp-stage-title');
  const descEl = document.getElementById('pp-stage-desc');
  const formulaEl = document.getElementById('pp-stage-formula');
  const paramsEl = document.getElementById('pp-stage-params');
  const metricsEl = document.getElementById('pp-stage-metrics');
  const vizEl = document.getElementById('pp-stage-viz');

  titleEl.textContent = `Stage ${stage.num}: ${stage.title}`;
  descEl.textContent = stage.desc;
  formulaEl.textContent = stage.formula;
  if (paramsEl) {
    paramsEl.innerHTML = (stage.params || []).map((p) => `<li>${p}</li>`).join('');
  }

  const rec = scene.processing_record || {};
  const stk = rec.stack || {};
  const thr = rec.threshold || {};
  const pat = rec.patches || {};
  const man = scene.manifest || {};

  // Stage-specific real numbers from processing_record
  let statsHtml = '';
  if (stage.id === 'input') {
    statsHtml = `
      <div><span>Acquisition</span><strong>${scene.id}</strong></div>
      <div><span>Band / spacing</span><strong>${scene.band}-band, ${scene.pixel_m} m</strong></div>
      <div><span>Raster dimensions</span><strong>${scene.width.toLocaleString()} × ${scene.height.toLocaleString()} px</strong></div>
      <div><span>Calibration constant</span><strong>${man.calibration_constant ?? stk.calibration_constant ?? '—'} dB</strong></div>
      <div><span>Nominal incidence</span><strong>${man.nominal_incidence_deg ? man.nominal_incidence_deg.toFixed(2) + '°' : '—'}</strong></div>
    `;
  } else if (stage.id === 'valid') {
    statsHtml = `
      <div><span>Total pixels</span><strong>${(stk.total_px || 0).toLocaleString()}</strong></div>
      <div><span>Input valid (LH &amp; LV &gt; 0)</span><strong>${(stk.input_valid || 0).toLocaleString()} (${man.valid_pct ?? '—'}%)</strong></div>
      <div><span>Output valid</span><strong>${(stk.output_valid || 0).toLocaleString()}</strong></div>
      <div><span>Validity preserved</span><strong>${stk.validity_preserved ? 'Yes (100%)' : 'No'}</strong></div>
      <div><span>MA=128 / MA=16 valid</span><strong>${(stk.ma_128_valid || 0).toLocaleString()} / ${(stk.ma_16_valid || 0).toLocaleString()}</strong></div>
    `;
  } else if (stage.id === 'lee') {
    statsHtml = `
      <div><span>Filter window</span><strong>5 × 5 linear power</strong></div>
      <div><span>Noise variance (LH)</span><strong>${(stk.noise_variance_lh || 0).toExponential(3)}</strong></div>
      <div><span>Noise variance (LV)</span><strong>${(stk.noise_variance_lv || 0).toExponential(3)}</strong></div>
      <div><span>Lee fallback count (LH / LV)</span><strong>${stk.lee_fallback_lh ?? 0} / ${stk.lee_fallback_lv ?? 0}</strong></div>
      <div><span>Stack compute time</span><strong>${stk.stack_seconds ?? '—'} s</strong></div>
    `;
  } else if (stage.id === 'indices') {
    statsHtml = `
      <div><span>PPR median (p50)</span><strong>${thr.ppr_p50 ? thr.ppr_p50.toFixed(3) : '—'}</strong></div>
      <div><span>PPR p90 / p99</span><strong>${thr.ppr_p90 ? thr.ppr_p90.toFixed(3) : '—'} / ${thr.ppr_p99 ? thr.ppr_p99.toFixed(3) : '—'}</strong></div>
      <div><span>PPR min / max</span><strong>${thr.ppr_min ? thr.ppr_min.toFixed(3) : '—'} / ${thr.ppr_max ? thr.ppr_max.toFixed(1) : '—'}</strong></div>
      <div><span>Otsu threshold (PPR)</span><strong>${scene.threshold_ppr.toFixed(3)}</strong></div>
      <div><span>NPD at threshold</span><strong>${scene.npd_at_threshold.toFixed(3)}</strong></div>
    `;
  } else {
    statsHtml = `
      <div><span>Otsu threshold (PPR)</span><strong>${scene.threshold_ppr.toFixed(3)}</strong></div>
      <div><span>MA=128 valid pixels</span><strong>${(thr.n_ma128_valid || 0).toLocaleString()}</strong></div>
      <div><span>Pixels above threshold</span><strong>${(thr.n_above || 0).toLocaleString()} (${thr.pct_above ? thr.pct_above.toFixed(2) + '%' : '—'})</strong></div>
      <div><span>Patches extracted (64×64)</span><strong>${(pat.n_patches ?? scene.n_patches ?? 0).toLocaleString()}</strong></div>
      <div><span>Mean patch positive rate</span><strong>${pat.mean_positive_fraction ? (pat.mean_positive_fraction * 100).toFixed(2) + '%' : '—'}</strong></div>
    `;
  }
  metricsEl.innerHTML = statsHtml;

  // Render visual output using saved binary grids / compliant quicklooks
  vizEl.innerHTML = '<p style="color:var(--color-silver);padding:1rem">Loading saved stage output…</p>';
  try {
    if (stage.id === 'input') {
      vizEl.innerHTML = `
        <div class="pp-stage-dual">
          <div>
            <p class="pp-fig-label">Saved LH backscatter quicklook (dB)</p>
            <img src="${assetUrl(`images/scenes/${scene.id}/lh.png`)}" alt="Saved LH backscatter image for ${getSceneDateTime(scene)}" />
          </div>
          <div>
            <p class="pp-fig-label">Saved LV backscatter quicklook (dB)</p>
            <img src="${assetUrl(`images/scenes/${scene.id}/lv.png`)}" alt="Saved LV backscatter image for ${getSceneDateTime(scene)}" />
          </div>
        </div>
      `;
    } else if (stage.id === 'valid') {
      const manifest = await loadManifest(scene.id, 'preprocessing');
      const validGrid = await loadGrid(scene.id, 'valid', manifest);
      const wrap = document.createElement('div');
      wrap.innerHTML = '<p class="pp-fig-label">Valid pixel fraction (128 m cell grid: black = unobserved, silver/moon = observed)</p>';
      const cvs = document.createElement('canvas');
      paintGridToCanvas(cvs, validGrid, manifest.grid_w, manifest.grid_h, colourRampBackscatter, 0, 1);
      cvs.className = 'pp-stage-canvas';
      wrap.appendChild(cvs);
      vizEl.replaceChildren(wrap);
    } else if (stage.id === 'lee') {
      renderLeeComparisonWidget(vizEl, scene);
    } else if (stage.id === 'indices') {
      const manifest = await loadManifest(scene.id, 'preprocessing');
      const [pprGrid, npdGrid] = await Promise.all([
        loadGrid(scene.id, 'ppr_log10', manifest),
        loadGrid(scene.id, 'npd', manifest),
      ]);
      const wrap = document.createElement('div');
      wrap.className = 'pp-stage-dual';

      const c1Wrap = document.createElement('div');
      c1Wrap.innerHTML = '<p class="pp-fig-label">log10(PPR) rendered with navy-slate-gold-moon ramp</p>';
      const cvs1 = document.createElement('canvas');
      paintGridToCanvas(cvs1, pprGrid, manifest.grid_w, manifest.grid_h, colourRampRatio, -0.6, 0.6);
      cvs1.className = 'pp-stage-canvas';
      c1Wrap.appendChild(cvs1);

      const c2Wrap = document.createElement('div');
      c2Wrap.innerHTML = '<p class="pp-fig-label">NPD proxy rendered with pale ice - moon - dark gold diverging ramp</p>';
      const cvs2 = document.createElement('canvas');
      paintGridToCanvas(cvs2, npdGrid, manifest.grid_w, manifest.grid_h, colourRampNPD, -0.6, 0.6);
      cvs2.className = 'pp-stage-canvas';
      c2Wrap.appendChild(cvs2);

      wrap.append(c1Wrap, c2Wrap);
      vizEl.replaceChildren(wrap);
    } else {
      const manifest = await loadManifest(scene.id, 'preprocessing');
      const pilrGrid = await loadGrid(scene.id, 'pilr', manifest);
      const wrap = document.createElement('div');
      wrap.innerHTML = `<p class="pp-fig-label">PILR (Proxy Ice-Likeness Rate): share of pixels above Otsu PPR = ${scene.threshold_ppr.toFixed(3)}</p>`;
      const cvs = document.createElement('canvas');
      paintGridToCanvas(cvs, pilrGrid, manifest.grid_w, manifest.grid_h, colourRampRatio, 0, 0.6);
      cvs.className = 'pp-stage-canvas';
      wrap.appendChild(cvs);
      vizEl.replaceChildren(wrap);
    }
  } catch (err) {
    vizEl.innerHTML = '';
    showPageError(vizEl, 'Could not render stage output', err);
  }
}

/**
 * Interactive Lee filter Before/After comparison using a real saved 4m Shackleton crop
 * (After = actual saved Lee-filtered 4m output; Before = illustrative synthetic multiplicative
 * single-look speckle added onto the saved crop strictly for visual comparison of speckle noise).
 */
function renderLeeComparisonWidget(container, scene) {
  container.innerHTML = `
    <div class="lee-box">
      <div class="lee-meta">
        <p style="margin:0 0 0.5rem;color:var(--color-moon)">
          <strong>Filter configuration (fixed):</strong> 5 × 5 validity-aware Lee filter applied in the <strong>linear power domain</strong> (DN²), using one global noise variance per acquisition and an 8 px tile halo.
        </p>
        <p style="margin:0 0 0.75rem;color:var(--color-silver);font-size:0.875rem">
          Left ("Before"): illustrative single-look multiplicative speckle added to visualize unfiltered grain (original Level-1 speckled rasters are 42 GB and not stored in web_assets). Right ("After"): actual saved 4 m Lee-filtered LH radar crop (${scene.date === '20251003' ? 'Shackleton crop from 2025-10-03' : 'Shackleton crop'}).
        </p>
      </div>
      <div class="lee-compare-wrap" id="lee-compare-wrap">
        <canvas id="lee-cvs-after" width="512" height="512"></canvas>
        <canvas id="lee-cvs-before" width="512" height="512"></canvas>
        <div class="lee-divider" id="lee-divider" style="left:50%"></div>
        <span class="lee-label lee-label--left">Before (visible speckle illustration)</span>
        <span class="lee-label lee-label--right">After (saved 5×5 Lee-filtered LH)</span>
      </div>
      <div class="controls-row" style="margin-top:0.75rem;margin-bottom:0">
        <label for="lee-split-slider" style="color:var(--color-silver)">Compare split position:</label>
        <input type="range" id="lee-split-slider" min="5" max="95" value="50" style="flex:1;max-width:340px" />
        <span id="lee-split-pct" style="color:var(--color-gold);font-variant-numeric:tabular-nums">50%</span>
      </div>
    </div>
  `;

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = assetUrl('images/crops/shackleton_centre_lh.png');
  img.onload = () => {
    const cAfter = document.getElementById('lee-cvs-after');
    const cBefore = document.getElementById('lee-cvs-before');
    if (!cAfter || !cBefore) return;
    const ctxA = cAfter.getContext('2d');
    const ctxB = cBefore.getContext('2d');
    ctxA.drawImage(img, 0, 0, 512, 512);
    const id = ctxA.getImageData(0, 0, 512, 512);
    const data = new Uint8ClampedArray(id.data);

    // Deterministic seeded multiplicative speckle for visual comparison only
    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      // Exponential/Gamma look-1 speckle multiplier mean 1.0
      const u = Math.max(0.05, rand());
      const mult = 0.55 + 0.45 * (-Math.log(u));
      const lum = Math.max(0, Math.min(255, Math.round(data[i] * mult)));
      data[i] = lum;
      data[i + 1] = lum;
      data[i + 2] = lum;
    }
    ctxB.putImageData(new ImageData(data, 512, 512), 0, 0);
  };

  const slider = document.getElementById('lee-split-slider');
  const divider = document.getElementById('lee-divider');
  const cBefore = document.getElementById('lee-cvs-before');
  const pctLabel = document.getElementById('lee-split-pct');
  const wrap = document.getElementById('lee-compare-wrap');

  const updateSplit = (pct) => {
    const p = Math.max(2, Math.min(98, pct));
    divider.style.left = `${p}%`;
    cBefore.style.clipPath = `inset(0 ${100 - p}% 0 0)`;
    pctLabel.textContent = `${Math.round(p)}%`;
  };
  updateSplit(50);

  slider.addEventListener('input', () => updateSplit(parseFloat(slider.value)));

  let draggingSplit = false;
  wrap.addEventListener('mousedown', (e) => {
    draggingSplit = true;
    const rect = wrap.getBoundingClientRect();
    const pct = ((e.clientX - rect.left) / rect.width) * 100;
    slider.value = String(Math.round(pct));
    updateSplit(pct);
  });
  window.addEventListener('mousemove', (e) => {
    if (!draggingSplit || !wrap.isConnected) return;
    const rect = wrap.getBoundingClientRect();
    const pct = ((e.clientX - rect.left) / rect.width) * 100;
    slider.value = String(Math.round(pct));
    updateSplit(pct);
  });
  window.addEventListener('mouseup', () => {
    draggingSplit = false;
  });
}

// ---------------------------------------------------------------------------
// Canvas Grid Painting & Viewport Fitting (Part 1 #5)
// ---------------------------------------------------------------------------

function paintGridToCanvas(canvas, data, w, h, rampFn, vmin, vmax) {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(w, h);
  const px = imgData.data;
  const lut = rampFn._lut;
  const span = vmax - vmin;
  const invSpan = span !== 0 ? 1 / span : 0;

  for (let i = 0; i < w * h; i++) {
    const val = data[i];
    const p = i * 4;
    if (!Number.isFinite(val)) {
      px[p + 3] = 0;
      continue;
    }
    const t = Math.max(0, Math.min(1, (val - vmin) * invSpan));
    const idx = Math.round(t * 255) * 4;
    px[p] = lut[idx];
    px[p + 1] = lut[idx + 1];
    px[p + 2] = lut[idx + 2];
    px[p + 3] = lut[idx + 3];
  }
  ctx.putImageData(imgData, 0, 0);
}

// ---------------------------------------------------------------------------
// 2. SCENES TAB (Interactive Explorer)
// ---------------------------------------------------------------------------

function initExplorerTab() {
  const listEl = document.getElementById('sc-list');
  listEl.innerHTML = '';

  state.scenes.forEach((s) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sc-item';
    btn.dataset.sceneId = s.id;
    btn.innerHTML = `
      <div class="sc-item-title">${getSceneDateTime(s)}</div>
      <div class="sc-item-badges">${makeSceneBadgesHtml(s)}</div>
    `;
    btn.addEventListener('click', () => selectExplorerScene(s));
    listEl.appendChild(btn);
  });

  const thrSlider = document.getElementById('sc-thr-slider');
  const thrVal = document.getElementById('sc-thr-val');
  const thrResetBtn = document.getElementById('sc-thr-reset');
  const opSlider = document.getElementById('sc-op-slider');
  const opVal = document.getElementById('sc-op-val');
  const compareChk = document.getElementById('sc-compare-chk');
  const compareSel = document.getElementById('sc-compare-sel');
  const swipeSlider = document.getElementById('sc-swipe-slider');

  thrSlider.value = state.threshold.toFixed(2);
  thrVal.textContent = state.threshold.toFixed(2);

  thrSlider.addEventListener('input', async () => {
    state.threshold = parseFloat(thrSlider.value);
    thrVal.textContent = state.threshold.toFixed(2);
    updateThresholdDemoBadge();
    renderHistogramAndJoint();
    await updateThresholdOverlay();
    redrawExplorer();
    syncHash();
  });

  if (thrResetBtn) {
    thrResetBtn.addEventListener('click', async () => {
      if (!state.scene || !Number.isFinite(state.scene.threshold_ppr)) return;
      state.threshold = Math.max(0.8, Math.min(3.0, state.scene.threshold_ppr));
      thrSlider.value = state.threshold.toFixed(2);
      thrVal.textContent = state.threshold.toFixed(2);
      updateThresholdDemoBadge();
      renderHistogramAndJoint();
      await updateThresholdOverlay();
      redrawExplorer();
      syncHash();
    });
  }

  opSlider.addEventListener('input', () => {
    state.opacity = parseFloat(opSlider.value);
    opVal.textContent = `${Math.round(state.opacity * 100)}%`;
    redrawExplorer();
  });

  compareChk.addEventListener('change', async () => {
    state.compareMode = compareChk.checked;
    document.getElementById('sc-compare-controls').hidden = !state.compareMode;
    if (state.compareMode) {
      await ensureExplorerLayerLoaded(state.compareLayer);
      paintOffscreenLayer(state.offscreenCompare, state.compareLayer);
    }
    redrawExplorer();
  });

  compareSel.addEventListener('change', async () => {
    state.compareLayer = compareSel.value;
    if (state.compareMode) {
      await ensureExplorerLayerLoaded(state.compareLayer);
      paintOffscreenLayer(state.offscreenCompare, state.compareLayer);
      redrawExplorer();
    }
  });

  swipeSlider.addEventListener('input', () => {
    state.swipePos = parseFloat(swipeSlider.value) / 100;
    redrawExplorer();
  });

  document.getElementById('sc-reset-view').addEventListener('click', () => {
    fitValidView();
    state.toolStart = null;
    state.toolEnd = null;
    document.getElementById('sc-tool-stats').innerHTML = '';
    redrawExplorer();
  });

  document.querySelectorAll('.sc-tool-btn').forEach((b) => {
    b.addEventListener('click', () => {
      state.toolMode = b.dataset.tool;
      document.querySelectorAll('.sc-tool-btn').forEach((x) => x.classList.toggle('is-active', x === b));
      state.toolStart = null;
      state.toolEnd = null;
      document.getElementById('sc-tool-stats').innerHTML = '';
      redrawExplorer();
    });
  });

  wireExplorerCanvasEvents();
}

async function selectExplorerScene(scene) {
  if (!scene) return;
  state.scene = scene;
  state.manifest = null;
  state.modelManifest = null;
  state.geInterpGrid = null;
  state.toolStart = null;
  state.toolEnd = null;
  document.getElementById('sc-tool-stats').innerHTML = '';

  document.querySelectorAll('.sc-item').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.sceneId === scene.id);
  });

  // Update metadata bar
  document.getElementById('sc-meta-bar').innerHTML = `
    <div><span>Acquisition</span><strong>${scene.id}</strong></div>
    <div><span>Date &amp; time (UTC)</span><strong>${getSceneDateTime(scene)}</strong></div>
    <div><span>Band &amp; spacing</span><strong>${scene.band}-band (${scene.pixel_m} m raw / ${scene.band === 'S' ? 100 : 128} m cell)</strong></div>
    <div><span>Dimensions</span><strong>${scene.width.toLocaleString()} × ${scene.height.toLocaleString()} px</strong></div>
    <div><span>Split role</span><strong>${scene.role}</strong></div>
    <div><span>Georeference</span><strong style="color:${scene.georef_ok ? 'var(--color-ice)' : 'var(--color-gold)'}">${scene.georef_ok ? 'verified' : 'georeference unverified'}</strong></div>
    <div><span>Otsu threshold</span><strong>${scene.threshold_ppr.toFixed(3)}</strong></div>
    <div><span>Patches / pos. median</span><strong>${(scene.n_patches || 0).toLocaleString()} / ${((scene.pos_frac_quantiles?.p50 || 0) * 100).toFixed(1)}%</strong></div>
  `;

  // Use scene threshold unless hash explicitly set one
  if (!state._hashThresholdUsed && Number.isFinite(scene.threshold_ppr)) {
    state.threshold = Math.max(0.8, Math.min(3.0, scene.threshold_ppr));
    document.getElementById('sc-thr-slider').value = state.threshold.toFixed(2);
    document.getElementById('sc-thr-val').textContent = state.threshold.toFixed(2);
  }
  state._hashThresholdUsed = false;
  updateThresholdDemoBadge();

  const loadingEl = document.getElementById('sc-loading');
  const errEl = document.getElementById('sc-error');
  errEl.innerHTML = '';
  loadingEl.hidden = false;
  loadingEl.textContent = `Loading ${getSceneDateTime(scene)} manifest and grids…`;

  try {
    state.manifest = await loadManifest(scene.id, 'preprocessing');
    const availLayers = ['lh', 'lv', 'ppr_log10', 'npd', 'inc', 'valid', 'pilr'];

    if (scene.id === TEST_SCENE_ID) {
      try {
        state.modelManifest = await loadManifest(scene.id, 'model');
        availLayers.push('score', 'rci');
      } catch {
        // Optional
      }
    }

    if (!availLayers.includes(state.activeLayer)) {
      state.activeLayer = 'lh';
    }

    buildExplorerLayerButtons(availLayers);

    // Populate compare dropdown
    const compareSel = document.getElementById('sc-compare-sel');
    compareSel.innerHTML = availLayers
      .map((l) => `<option value="${l}">${LAYER_SPECS[l]?.label || l}</option>`)
      .join('');
    if (!availLayers.includes(state.compareLayer)) state.compareLayer = 'lv';
    compareSel.value = state.compareLayer;

    // Load valid layer first for tight swath bounding box + active layer + threshold overlay
    const [, validGrid] = await Promise.all([
      ensureExplorerLayerLoaded(state.activeLayer),
      ensureExplorerLayerLoaded('valid'),
    ]);

    state.validBounds = computeValidBounds(validGrid, state.manifest.grid_w, state.manifest.grid_h);
    paintOffscreenLayer(state.offscreenMain, state.activeLayer);
    updateLayerLegend();

    if (state.compareMode) {
      await ensureExplorerLayerLoaded(state.compareLayer);
      paintOffscreenLayer(state.offscreenCompare, state.compareLayer);
    }

    await updateThresholdOverlay();
    fitValidView();
    renderHistogramAndJoint();
    redrawExplorer();
    updateReadoutPlaceholder();
    loadingEl.hidden = true;
    syncHash();
  } catch (err) {
    loadingEl.hidden = true;
    showPageError(
      errEl,
      `Could not load scene ${getSceneDateTime(scene)}`,
      err,
      assetUrl(`preprocessing/grids/${scene.id}/manifest.json`)
    );
  }
}

async function ensureExplorerLayerLoaded(layerName) {
  const key = `${state.scene.id}:${layerName}`;
  if (state.grids.has(key)) return state.grids.get(key);
  const man = (layerName === 'score' || layerName === 'rci') ? state.modelManifest : state.manifest;
  const grid = await loadGrid(state.scene.id, layerName, man);
  state.grids.set(key, grid);
  return grid;
}

function buildExplorerLayerButtons(layers) {
  const wrap = document.getElementById('sc-layer-tabs');
  wrap.innerHTML = '';
  layers.forEach((l) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sc-layer-btn' + (l === state.activeLayer ? ' is-active' : '');
    btn.textContent = LAYER_SPECS[l] ? LAYER_SPECS[l].label : l;
    btn.addEventListener('click', async () => {
      state.activeLayer = l;
      wrap.querySelectorAll('.sc-layer-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      const loadingEl = document.getElementById('sc-loading');
      const errEl = document.getElementById('sc-error');
      errEl.innerHTML = '';
      loadingEl.hidden = false;
      loadingEl.textContent = `Decoding ${l} layer…`;
      try {
        await ensureExplorerLayerLoaded(l);
        paintOffscreenLayer(state.offscreenMain, l);
        updateLayerLegend();
        redrawExplorer();
        syncHash();
      } catch (err) {
        showPageError(errEl, `Failed to load layer "${l}"`, err);
      } finally {
        loadingEl.hidden = true;
      }
    });
    wrap.appendChild(btn);
  });
}

function getLayerRange(layerName) {
  const spec = LAYER_SPECS[layerName] || { vmin: 0, vmax: 1, unit: '' };
  let vmin = spec.vmin;
  let vmax = spec.vmax;
  if ((layerName === 'lh' || layerName === 'lv') && state.scene?.band === 'S') {
    vmin = -24;
    vmax = 0;
  }
  return { vmin, vmax, spec };
}

function paintOffscreenLayer(offscreen, layerName) {
  if (!state.manifest) return;
  const key = `${state.scene.id}:${layerName}`;
  const grid = state.grids.get(key);
  if (!grid) return;
  const { vmin, vmax } = getLayerRange(layerName);
  const ramp = getRampForLayer(layerName);
  paintGridToCanvas(offscreen, grid, state.manifest.grid_w, state.manifest.grid_h, ramp, vmin, vmax);
}

const LAYER_INFO_NOTES = {
  lh: '<strong>LH sigma0 (dB):</strong> Calibrated like-receive backscatter in decibels (5×5 linear-power Lee filtered; K_cal = 70.308868 dB). Unobserved fill stays transparent.',
  lv: '<strong>LV sigma0 (dB):</strong> Calibrated cross-receive backscatter in decibels (5×5 linear-power Lee filtered; K_cal = 70.308868 dB). Higher noise sensitivity in radar shadow.',
  ppr_log10: '<strong>log10(PPR):</strong> Polarisation Power Ratio (LV_power / LH_power) on a log10 scale. <em>Amplitude-only proxy for CPR</em> — never a direct confirmed-ice indicator.',
  npd: '<strong>NPD proxy:</strong> Normalised Polarisation Difference (LH − LV)/(LH + LV) in [-1, +1]. <em>Amplitude-only proxy for DOP</em> — true DOP requires Stokes phase.',
  inc: '<strong>Incidence angle (deg):</strong> Unmodified geometry from the PDS4 IN product across swath width.',
  valid: '<strong>Valid pixel fraction (MA = 128 &amp; finite):</strong> Share of original pixels within each summary cell that passed validity masking (0 = excluded border/void, 1 = fully valid).',
  pilr: '<strong>PILR (Proxy Ice-Likeness Rate):</strong> Fraction of valid pixels in each summary cell exceeding the scene Otsu PPR threshold. <em>Ranking index only — not confirmed ice probability.</em>',
  score: '<strong>Model 1 candidate score (gbm-pixel, 128 m mean):</strong> 2025-10-03 test-scene score averaged to 128 m cells (compresses 4 m extremes to ~19–46%). <em>Proxy ranking, not probability.</em>',
  rci: '<strong>RCI percentile:</strong> Within-scene percentile rank of the Model 1 score (0–100%). Uniform statistical rank — not a calibrated detection confidence.',
};

function updateThresholdDemoBadge() {
  const noteEl = document.getElementById('sc-thr-mode-note');
  const resetBtn = document.getElementById('sc-thr-reset');
  if (!noteEl || !state.scene) return;
  const otsu = state.scene.threshold_ppr;
  const isDefault = Math.abs(state.threshold - otsu) < 0.015;
  noteEl.textContent = isDefault
    ? `Saved scene Otsu (${otsu.toFixed(3)})`
    : `Interactive demonstration (Otsu = ${otsu.toFixed(3)})`;
  if (resetBtn) resetBtn.disabled = isDefault;
}

function updateLayerLegend() {
  const { vmin, vmax, spec } = getLayerRange(state.activeLayer);
  const title = document.getElementById('sc-legend-title');
  const ticks = document.getElementById('sc-legend-ticks');
  const rampCvs = document.getElementById('sc-legend-ramp');
  const infoEl = document.getElementById('sc-layer-info');

  if (infoEl) {
    infoEl.innerHTML = LAYER_INFO_NOTES[state.activeLayer] || `${spec.label || state.activeLayer} (${spec.unit || ''})`;
  }

  title.textContent = `${spec.label || state.activeLayer} (${spec.unit || ''})`;
  const mid = (vmin + vmax) / 2;
  ticks.innerHTML = `<span>${vmin}</span><span>${mid.toFixed(2)}</span><span>${vmax}</span>`;

  const rampFn = getRampForLayer(state.activeLayer);
  const ctx = rampCvs.getContext('2d');
  const w = rampCvs.width;
  const h = rampCvs.height;
  const img = ctx.createImageData(w, h);
  for (let x = 0; x < w; x++) {
    const rgba = rampFn(x / (w - 1));
    for (let y = 0; y < h; y++) {
      const idx = (y * w + x) * 4;
      img.data[idx] = rgba[0];
      img.data[idx + 1] = rgba[1];
      img.data[idx + 2] = rgba[2];
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

async function updateThresholdOverlay() {
  if (!state.manifest || !state.scene) return;
  try {
    state.geInterpGrid = await interpolateGeLayers(state.manifest, state.threshold);
    paintGridToCanvas(
      state.offscreenOverlay,
      state.geInterpGrid,
      state.manifest.grid_w,
      state.manifest.grid_h,
      colourRampThreshold,
      0,
      0.7
    );
  } catch (err) {
    console.warn('Threshold interpolation overlay failed:', err);
  }
}

function fitValidView() {
  const canvas = document.getElementById('sc-canvas');
  const wrap = document.getElementById('sc-viewport');
  if (!canvas || !wrap || !state.manifest) return;

  const vw = wrap.clientWidth || 640;
  const vh = wrap.clientHeight || 520;
  if (canvas.width !== vw || canvas.height !== vh) {
    canvas.width = vw;
    canvas.height = vh;
  }

  const b = state.validBounds || {
    minCol: 0,
    minRow: 0,
    boxWidth: state.manifest.grid_w,
    boxHeight: state.manifest.grid_h,
  };
  const padFactor = 0.92;
  const scale = Math.min((vw * padFactor) / b.boxWidth, (vh * padFactor) / b.boxHeight);
  const centerX = b.minCol + b.boxWidth / 2;
  const centerY = b.minRow + b.boxHeight / 2;

  state.view.scale = scale;
  state.view.tx = vw / 2 - centerX * scale;
  state.view.ty = vh / 2 - centerY * scale;
}

function redrawExplorer() {
  const canvas = document.getElementById('sc-canvas');
  const wrap = document.getElementById('sc-viewport');
  if (!canvas || !wrap || !state.manifest) return;

  const vw = wrap.clientWidth || 640;
  const vh = wrap.clientHeight || 520;
  if (canvas.width !== vw || canvas.height !== vh) {
    canvas.width = vw;
    canvas.height = vh;
  }

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0c1422';
  ctx.fillRect(0, 0, vw, vh);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(state.view.tx, state.view.ty);
  ctx.scale(state.view.scale, state.view.scale);
  ctx.globalAlpha = state.opacity;

  ctx.drawImage(state.offscreenMain, 0, 0);

  // Threshold gold-alpha overlay on ratio/pilr layers
  if ((state.activeLayer === 'ppr_log10' || state.activeLayer === 'pilr') && state.geInterpGrid) {
    ctx.globalAlpha = Math.min(1, state.opacity * 0.72);
    ctx.drawImage(state.offscreenOverlay, 0, 0);
  }
  ctx.restore();

  // Compare swipe layer
  if (state.compareMode && state.offscreenCompare.width > 0) {
    const splitX = Math.round(vw * state.swipePos);
    ctx.save();
    ctx.beginPath();
    ctx.rect(splitX, 0, vw - splitX, vh);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(state.view.tx, state.view.ty);
    ctx.scale(state.view.scale, state.view.scale);
    ctx.globalAlpha = state.opacity;
    ctx.drawImage(state.offscreenCompare, 0, 0);
    ctx.restore();

    ctx.strokeStyle = '#b79c62';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(splitX, 0);
    ctx.lineTo(splitX, vh);
    ctx.stroke();
  }

  // Tool overlay: rect or ruler
  if (state.toolStart && state.toolEnd) {
    const p1 = gridToScreen(state.toolStart.col, state.toolStart.row);
    const p2 = gridToScreen(state.toolEnd.col, state.toolEnd.row);
    ctx.save();
    if (state.toolMode === 'rect') {
      const rx = Math.min(p1.x, p2.x);
      const ry = Math.min(p1.y, p2.y);
      const rw = Math.abs(p2.x - p1.x);
      const rh = Math.abs(p2.y - p1.y);
      ctx.fillStyle = 'rgba(183, 156, 98, 0.16)';
      ctx.strokeStyle = '#b79c62';
      ctx.lineWidth = 1.5;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
    } else if (state.toolMode === 'ruler') {
      ctx.strokeStyle = '#d3dfe3';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.fillStyle = '#b79c62';
      ctx.fillRect(p1.x - 3, p1.y - 3, 6, 6);
      ctx.fillRect(p2.x - 3, p2.y - 3, 6, 6);
    }
    ctx.restore();
  }

  updateScaleBar();
}

function screenToGrid(sx, sy) {
  return {
    col: Math.floor((sx - state.view.tx) / state.view.scale),
    row: Math.floor((sy - state.view.ty) / state.view.scale),
  };
}

function gridToScreen(col, row) {
  return {
    x: col * state.view.scale + state.view.tx,
    y: row * state.view.scale + state.view.ty,
  };
}

function updateScaleBar() {
  const barEl = document.getElementById('sc-scale-bar');
  const labelEl = document.getElementById('sc-scale-label');
  if (!barEl || !labelEl || !state.manifest) return;
  const cellM = state.manifest.cell_m || 128;
  const pxPerMetre = state.view.scale / cellM;
  const targetPx = 90;
  const rawMeters = targetPx / Math.max(pxPerMetre, 1e-6);
  const candidatesKm = [1, 2, 5, 10, 20, 25, 50, 100];
  let bestKm = 10;
  for (const km of candidatesKm) {
    if (km * 1000 >= rawMeters * 0.6) {
      bestKm = km;
      break;
    }
  }
  const barPx = Math.max(24, Math.min(180, Math.round(bestKm * 1000 * pxPerMetre)));
  barEl.style.width = `${barPx}px`;
  const geoSuffix = state.scene && !state.scene.georef_ok ? ' (nominal spacing)' : '';
  labelEl.textContent = `${bestKm} km${geoSuffix}`;
}

function wireExplorerCanvasEvents() {
  const canvas = document.getElementById('sc-canvas');
  if (!canvas) return;

  canvas.addEventListener('wheel', (e) => {
    if (!state.manifest) return;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextScale = Math.max(0.25, Math.min(30, state.view.scale * factor));
    const gx = (mx - state.view.tx) / state.view.scale;
    const gy = (my - state.view.ty) / state.view.scale;
    state.view.scale = nextScale;
    state.view.tx = mx - gx * nextScale;
    state.view.ty = my - gy * nextScale;
    redrawExplorer();
  }, { passive: false });

  canvas.addEventListener('mousedown', (e) => {
    if (!state.manifest) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (state.toolMode === 'pan') {
      state.drag = { active: true, startX: e.clientX, startY: e.clientY, origTx: state.view.tx, origTy: state.view.ty };
      canvas.style.cursor = 'grabbing';
    } else {
      const g = screenToGrid(sx, sy);
      state.drag = { active: true };
      state.toolStart = g;
      state.toolEnd = g;
      redrawExplorer();
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (!state.drag.active || state.activeTab !== 'scenes') return;
    if (state.toolMode === 'pan') {
      state.view.tx = state.drag.origTx + (e.clientX - state.drag.startX);
      state.view.ty = state.drag.origTy + (e.clientY - state.drag.startY);
      redrawExplorer();
    } else {
      const rect = canvas.getBoundingClientRect();
      state.toolEnd = screenToGrid(e.clientX - rect.left, e.clientY - rect.top);
      redrawExplorer();
    }
  });

  window.addEventListener('mouseup', () => {
    if (!state.drag.active) return;
    state.drag.active = false;
    canvas.style.cursor = state.toolMode === 'pan' ? 'grab' : 'crosshair';
    if (state.toolMode !== 'pan' && state.toolStart && state.toolEnd) {
      computeToolStats();
    }
  });

  canvas.addEventListener('mousemove', (e) => {
    if (!state.manifest || !state.scene) return;
    const rect = canvas.getBoundingClientRect();
    const { col, row } = screenToGrid(e.clientX - rect.left, e.clientY - rect.top);
    updateHoverReadout(col, row);
  });

  window.addEventListener('resize', () => {
    if (state.activeTab === 'scenes' && state.manifest) {
      redrawExplorer();
    }
  });
}

function updateReadoutPlaceholder() {
  document.getElementById('sc-readout-body').innerHTML =
    '<p style="color:var(--color-tertiary);margin:0">Move over the map to inspect calibrated cell values.</p>';
}

function updateHoverReadout(col, row) {
  const out = document.getElementById('sc-readout-body');
  if (!state.manifest || !state.scene) return;
  const W = state.manifest.grid_w;
  const H = state.manifest.grid_h;
  if (col < 0 || col >= W || row < 0 || row >= H) {
    updateReadoutPlaceholder();
    return;
  }

  const idx = row * W + col;
  const { x, y } = cellToMetres(row, col, state.manifest);
  const latLon = metresToLatLon(x, y, state.scene);

  const georefVerified = Boolean(state.scene.georef_ok);
  const rows = [
    ['Cell (col, row)', `${col}, ${row}`],
    [
      georefVerified ? 'Polar stereo X, Y (m)' : 'Map X, Y',
      georefVerified
        ? `${x.toFixed(0)}, ${y.toFixed(0)}`
        : '<span style="color:var(--color-gold)">hidden (georeference unverified)</span>',
    ],
    [
      'Lat, Lon',
      latLon
        ? `${latLon.lat.toFixed(4)}°, ${latLon.lon.toFixed(3)}°`
        : '<span style="color:var(--color-gold)">hidden (georeference unverified)</span>',
    ],
  ];

  const order = ['lh', 'lv', 'ppr_log10', 'npd', 'inc', 'pilr', 'valid', 'score', 'rci'];
  for (const l of order) {
    const grid = state.grids.get(`${state.scene.id}:${l}`);
    if (!grid) continue;
    const v = grid[idx];
    if (l === 'ppr_log10') {
      rows.push(['PPR (10^log10)', Number.isFinite(v) ? `${Math.pow(10, v).toFixed(4)} (${v.toFixed(3)})` : '—']);
    } else if (l === 'pilr') {
      rows.push(['PILR', Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : '—']);
    } else if (l === 'valid') {
      rows.push(['Observed fraction', Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : '—']);
    } else if (l === 'score') {
      rows.push(['Stored score (ranking)', Number.isFinite(v) ? `${v.toFixed(0)}` : '—']);
    } else if (l === 'rci') {
      rows.push(['RCI percentile', Number.isFinite(v) ? `${v.toFixed(0)}%` : '—']);
    } else {
      const label = LAYER_SPECS[l]?.label || l;
      rows.push([label, Number.isFinite(v) ? v.toFixed(3) : '—']);
    }
  }

  if (state.geInterpGrid) {
    const ge = state.geInterpGrid[idx];
    rows.push([`Share >= ${state.threshold.toFixed(2)}`, Number.isFinite(ge) ? `${(ge * 100).toFixed(1)}%` : '—']);
  }

  out.innerHTML = rows
    .map(([k, v]) => `<div class="sc-rd-row"><span>${k}</span><span>${v}</span></div>`)
    .join('');
}

async function computeToolStats() {
  const box = document.getElementById('sc-tool-stats');
  if (!state.toolStart || !state.toolEnd || !state.manifest) return;
  const W = state.manifest.grid_w;
  const H = state.manifest.grid_h;
  const cellM = state.manifest.cell_m || 128;

  if (state.toolMode === 'ruler') {
    const dc = state.toolEnd.col - state.toolStart.col;
    const dr = state.toolEnd.row - state.toolStart.row;
    const distM = Math.hypot(dc * cellM, dr * cellM);
    box.innerHTML = `
      <div class="sc-tool-box">
        <strong>Distance ruler</strong>
        <p>${Math.round(distM).toLocaleString()} m (${(distM / 1000).toFixed(2)} km)</p>
      </div>
    `;
    return;
  }

  const c0 = Math.max(0, Math.min(state.toolStart.col, state.toolEnd.col));
  const c1 = Math.min(W - 1, Math.max(state.toolStart.col, state.toolEnd.col));
  const r0 = Math.max(0, Math.min(state.toolStart.row, state.toolEnd.row));
  const r1 = Math.min(H - 1, Math.max(state.toolStart.row, state.toolEnd.row));

  box.innerHTML = '<p style="color:var(--color-silver)">Computing region statistics…</p>';
  const [lhG, lvG, pprG, npdG, validG] = await Promise.all([
    ensureExplorerLayerLoaded('lh'),
    ensureExplorerLayerLoaded('lv'),
    ensureExplorerLayerLoaded('ppr_log10'),
    ensureExplorerLayerLoaded('npd'),
    ensureExplorerLayerLoaded('valid'),
  ]);
  const geG = state.geInterpGrid;

  let wSum = 0, lhSum = 0, lvSum = 0, pprLogSum = 0, npdSum = 0, geSum = 0, validCells = 0;
  for (let r = r0; r <= r1; r++) {
    const rowOff = r * W;
    for (let c = c0; c <= c1; c++) {
      const i = rowOff + c;
      const w = validG[i];
      if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(lhG[i])) continue;
      validCells++;
      wSum += w;
      lhSum += lhG[i] * w;
      lvSum += lvG[i] * w;
      pprLogSum += pprG[i] * w;
      npdSum += npdG[i] * w;
      if (geG && Number.isFinite(geG[i])) geSum += geG[i] * w;
    }
  }

  if (validCells === 0) {
    box.innerHTML = '<div class="sc-tool-box"><strong>Region selection</strong><p>No valid radar cells inside box.</p></div>';
    return;
  }

  const meanPPR = Math.pow(10, pprLogSum / wSum);
  box.innerHTML = `
    <div class="sc-tool-box">
      <strong>Region stats (${validCells.toLocaleString()} valid cells)</strong>
      <div class="sc-rd-row"><span>Mean LH</span><span>${(lhSum / wSum).toFixed(2)} dB</span></div>
      <div class="sc-rd-row"><span>Mean LV</span><span>${(lvSum / wSum).toFixed(2)} dB</span></div>
      <div class="sc-rd-row"><span>Geometric mean PPR</span><span>${meanPPR.toFixed(3)}</span></div>
      <div class="sc-rd-row"><span>Mean NPD</span><span>${(npdSum / wSum).toFixed(3)}</span></div>
      <div class="sc-rd-row"><span>Share &ge; ${state.threshold.toFixed(2)}</span><span>${((geSum / wSum) * 100).toFixed(1)}%</span></div>
    </div>
  `;
}

function renderHistogramAndJoint() {
  if (!state.manifest || !state.scene) return;
  const hist = getHistogram(state.manifest, 'log10_ppr');
  const histCanvas = document.getElementById('sc-hist-canvas');
  const legendEl = document.getElementById('sc-hist-legend');

  if (hist && histCanvas) {
    const ctx = histCanvas.getContext('2d');
    const W = histCanvas.width;
    const H = histCanvas.height;
    const pad = { top: 8, right: 10, bottom: 26, left: 38 };
    const pW = W - pad.left - pad.right;
    const pH = H - pad.top - pad.bottom;

    ctx.fillStyle = '#0c1422';
    ctx.fillRect(0, 0, W, H);

    const counts = hist.counts;
    const [rMin, rMax] = hist.range;
    const maxCount = Math.max(...counts, 1);
    const binW = pW / counts.length;
    const logThr = Math.log10(state.threshold);
    const otsuLog = Math.log10(state.scene.threshold_ppr);

    // Subtle horizontal grid
    ctx.strokeStyle = 'rgba(85,103,125,0.28)';
    ctx.lineWidth = 1;
    for (let g = 0; g <= 2; g++) {
      const gy = pad.top + (pH * g) / 2;
      ctx.beginPath();
      ctx.moveTo(pad.left, gy);
      ctx.lineTo(pad.left + pW, gy);
      ctx.stroke();
    }

    counts.forEach((c, i) => {
      const binStart = rMin + (i / counts.length) * (rMax - rMin);
      const barH = (c / maxCount) * (pH - 2);
      ctx.fillStyle = binStart >= logThr ? 'rgba(183, 156, 98, 0.85)' : 'rgba(85, 103, 125, 0.6)';
      ctx.fillRect(pad.left + i * binW, pad.top + pH - barH, Math.max(binW, 1), barH);
    });

    const otsuX = pad.left + ((otsuLog - rMin) / (rMax - rMin)) * pW;
    ctx.strokeStyle = '#d3dfe3';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(otsuX, pad.top);
    ctx.lineTo(otsuX, pad.top + pH);
    ctx.stroke();
    ctx.setLineDash([]);

    const thrX = pad.left + ((logThr - rMin) / (rMax - rMin)) * pW;
    ctx.strokeStyle = '#b79c62';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(thrX, pad.top);
    ctx.lineTo(thrX, pad.top + pH);
    ctx.stroke();

    // Axes & ticks
    ctx.fillStyle = '#8d98a5';
    ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('max', pad.left - 4, pad.top + 9);
    ctx.fillText('0', pad.left - 4, pad.top + pH);
    ctx.textAlign = 'center';
    const midR = (rMin + rMax) / 2;
    ctx.fillText(rMin.toFixed(1), pad.left + 8, H - 6);
    ctx.fillText(`log10(PPR) (${midR.toFixed(1)})`, pad.left + pW / 2, H - 6);
    ctx.fillText(rMax.toFixed(1), pad.left + pW - 8, H - 6);

    const share = histogramShare(hist, logThr) * 100;
    const isDemo = Math.abs(state.threshold - state.scene.threshold_ppr) >= 0.015;
    legendEl.innerHTML = `
      <span><i class="dot-ice"></i>Saved Otsu: <strong>${state.scene.threshold_ppr.toFixed(3)}</strong></span>
      <span><i class="dot-gold"></i>${isDemo ? 'Interactive' : 'Active'}: <strong>${state.threshold.toFixed(2)}</strong></span>
      <span>Proxy-pos. share: <strong>${share.toFixed(1)}%</strong></span>
    `;
  }

  // Joint LH vs LV density plot
  const joint = getHistogram(state.manifest, 'lh_lv_joint');
  const jointCvs = document.getElementById('sc-joint-canvas');
  if (joint && jointCvs) {
    const bins = joint.bins || joint.counts.length;
    const W = 260;
    const H = 260;
    const pad = { top: 8, right: 8, bottom: 26, left: 32 };
    const pS = W - pad.left - pad.right;
    jointCvs.width = W;
    jointCvs.height = H;
    const ctx = jointCvs.getContext('2d');
    ctx.fillStyle = '#0c1422';
    ctx.fillRect(0, 0, W, H);
    const [jMin, jMax] = joint.range; // [-50, 10] dB typically

    let maxLog = 0;
    for (let r = 0; r < bins; r++) {
      for (let c = 0; c < bins; c++) {
        const v = Math.log1p(joint.counts[r][c]);
        if (v > maxLog) maxLog = v;
      }
    }

    const tmp = document.createElement('canvas');
    tmp.width = bins;
    tmp.height = bins;
    const tctx = tmp.getContext('2d');
    const img = tctx.createImageData(bins, bins);
    for (let r = 0; r < bins; r++) {
      for (let c = 0; c < bins; c++) {
        const val = Math.log1p(joint.counts[bins - 1 - r][c]);
        const t = maxLog > 0 ? val / maxLog : 0;
        const rgba = colourRampRatio(t);
        const p = (r * bins + c) * 4;
        img.data[p] = rgba[0];
        img.data[p + 1] = rgba[1];
        img.data[p + 2] = rgba[2];
        img.data[p + 3] = 255;
      }
    }
    tctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, pad.left, pad.top, pS, pS);

    // Moving threshold line: LV = LH + 10*log10(thr)
    const offsetDb = 10 * Math.log10(state.threshold);
    const dbToX = (db) => pad.left + ((db - jMin) / (jMax - jMin)) * pS;
    const dbToY = (db) => pad.top + pS - ((db - jMin) / (jMax - jMin)) * pS;

    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.left, pad.top, pS, pS);
    ctx.clip();
    ctx.strokeStyle = '#ece8de';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(dbToX(jMin), dbToY(jMin + offsetDb));
    ctx.lineTo(dbToX(jMax), dbToY(jMax + offsetDb));
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#8d98a5';
    ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`LH σ⁰ (${jMin}..${jMax} dB)`, pad.left + pS / 2, H - 6);
    ctx.save();
    ctx.translate(12, pad.top + pS / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('LV σ⁰ (dB)', 0, 0);
    ctx.restore();

    document.getElementById('sc-joint-caption').textContent =
      `White line marks LV − LH = ${offsetDb.toFixed(2)} dB (PPR = ${state.threshold.toFixed(2)}). Points above line are proxy-positive.`;
  }
}

// ---------------------------------------------------------------------------
// 3. PATCHES TAB (Real 4m Float16 Patch Lab — fixes patchesMeta.map crash)
// ---------------------------------------------------------------------------

function initPatchesTab() {
  const sceneSel = document.getElementById('pl-scene-select');
  sceneSel.innerHTML = state.scenes
    .map((s) => `<option value="${s.id}">${formatSceneLabel(s)}</option>`)
    .join('');
  sceneSel.value = state.patchesSceneId;
  sceneSel.addEventListener('change', () => {
    state.patchesSceneId = sceneSel.value;
    loadPatchesTab(state.patchesSceneId);
  });

  const chSel = document.getElementById('pl-channel-select');
  chSel.addEventListener('change', () => {
    state.patchChannel = parseInt(chSel.value, 10);
    renderPatchThumbnails();
  });

  const thrSlider = document.getElementById('pl-thr-slider');
  const thrVal = document.getElementById('pl-thr-val');
  const thrResetBtn = document.getElementById('pl-thr-reset');

  const updatePatchDemoReadout = () => {
    const lbl = document.getElementById('pl-live-label');
    const demoNote = document.getElementById('pl-thr-demo-note');
    const sc = state.scenes.find((s) => s.id === state.patchesSceneId);
    const otsu = sc?.threshold_ppr ?? state.patchThreshold;
    const isDemo = Math.abs(state.patchThreshold - otsu) >= 0.015;
    if (thrResetBtn) thrResetBtn.disabled = !isDemo;
    if (demoNote) {
      demoNote.textContent = isDemo
        ? `Interactive demonstration (active ${state.patchThreshold.toFixed(2)} vs saved Otsu ${otsu.toFixed(3)}) — not original experimental labels`
        : `At saved scene Otsu threshold (${otsu.toFixed(3)}) — drag slider to test sensitivity interactively`;
    }
    if (state.selectedPatchIdx >= 0 && state.patchesPkg) {
      const p = state.patchesPkg.patches[state.selectedPatchIdx];
      let validN = 0, demoPos = 0, savedPos = 0;
      for (let i = 0; i < 4096; i++) {
        if (p.label[i] === -1 || !Number.isFinite(p.channels[2][i])) continue;
        validN++;
        if (p.label[i] === 1) savedPos++;
        if (p.channels[2][i] > state.patchThreshold) demoPos++;
      }
      const demoPct = validN > 0 ? (demoPos / validN) * 100 : 0;
      const savedPct = validN > 0 ? (savedPos / validN) * 100 : 0;
      if (lbl) {
        lbl.textContent = `Demo relabel (PPR > ${state.patchThreshold.toFixed(2)}): ${demoPct.toFixed(1)}% vs Otsu ${savedPct.toFixed(1)}%`;
      }
    }
  };
  state._updatePatchDemoReadout = updatePatchDemoReadout;

  thrSlider.addEventListener('input', () => {
    state.patchThreshold = parseFloat(thrSlider.value);
    thrVal.textContent = state.patchThreshold.toFixed(2);
    if (state.selectedPatchIdx >= 0) {
      const liveCvs = document.getElementById('pl-live-relabel');
      if (liveCvs) paintPatchChannel(liveCvs, state.selectedPatchIdx, 6);
    }
    updatePatchDemoReadout();
  });

  if (thrResetBtn) {
    thrResetBtn.addEventListener('click', () => {
      const sc = state.scenes.find((s) => s.id === state.patchesSceneId);
      if (!sc || !Number.isFinite(sc.threshold_ppr)) return;
      state.patchThreshold = sc.threshold_ppr;
      thrSlider.value = state.patchThreshold.toFixed(2);
      thrVal.textContent = state.patchThreshold.toFixed(2);
      if (state.selectedPatchIdx >= 0) {
        const liveCvs = document.getElementById('pl-live-relabel');
        if (liveCvs) paintPatchChannel(liveCvs, state.selectedPatchIdx, 6);
      }
      updatePatchDemoReadout();
    });
  }

  // Render isolated positive % summary from label_diagnostics.json
  const diagBody = document.getElementById('pl-diag-tbody');
  diagBody.innerHTML = state.labelDiag
    .map(
      (d) => `
      <tr>
        <td>${d.scene}</td>
        <td>${d.thr.toFixed(3)}</td>
        <td>${d.pixel_pos_rate_pct.toFixed(1)}%</td>
        <td style="color:var(--color-gold)">${d.pixel_isolated_pct.toFixed(1)}%</td>
        <td>${d.region_pos_rate_pct.toFixed(1)}%</td>
        <td>${d.pos_with_absNPD_lt_0p13_pct.toFixed(1)}%</td>
      </tr>
    `
    )
    .join('');
}

async function loadPatchesTab(sceneId) {
  const gridEl = document.getElementById('pl-grid');
  const detailEl = document.getElementById('pl-detail');
  const errEl = document.getElementById('pl-error');
  errEl.innerHTML = '';
  gridEl.innerHTML = '<p style="color:var(--color-silver)">Loading and decoding Float16 patches…</p>';
  detailEl.innerHTML = '<p style="color:var(--color-tertiary)">Click a patch tile above to inspect all channels.</p>';
  state.selectedPatchIdx = -1;

  try {
    const pkg = await loadPatches(sceneId);
    state.patchesPkg = pkg;

    // Update threshold slider to this scene's Otsu threshold
    const sc = state.scenes.find((s) => s.id === sceneId);
    if (sc && Number.isFinite(sc.threshold_ppr)) {
      state.patchThreshold = sc.threshold_ppr;
      document.getElementById('pl-thr-slider').value = state.patchThreshold.toFixed(2);
      document.getElementById('pl-thr-val').textContent = state.patchThreshold.toFixed(2);
    }

    // Sort 80 patches by positive_fraction descending using pkg.rows (NOT pkg.map!)
    const rows = Array.isArray(pkg.rows) ? pkg.rows : [];
    state.patchOrder = rows
      .map((r, i) => ({ i, pos: r?.positive_fraction ?? 0 }))
      .sort((a, b) => b.pos - a.pos)
      .map((x) => x.i);

    renderPatchThumbnails();
    if (state.patchOrder.length > 0) {
      selectPatchDetail(state.patchOrder[0]);
    }
  } catch (err) {
    gridEl.innerHTML = '';
    showPageError(errEl, `Could not load patches for ${sceneId}`, err, assetUrl(`preprocessing/patches/${sceneId}/patches.json`));
  }
}

function renderPatchThumbnails() {
  const gridEl = document.getElementById('pl-grid');
  if (!state.patchesPkg) return;
  const rows = state.patchesPkg.rows;
  gridEl.innerHTML = '';

  state.patchOrder.forEach((idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pl-thumb-btn' + (idx === state.selectedPatchIdx ? ' is-active' : '');
    btn.title = `Patch #${rows[idx]?.patch_index ?? idx} — positive: ${((rows[idx]?.positive_fraction ?? 0) * 100).toFixed(1)}%`;

    const cvs = document.createElement('canvas');
    cvs.width = 64;
    cvs.height = 64;
    paintPatchChannel(cvs, idx, state.patchChannel);
    btn.appendChild(cvs);

    btn.addEventListener('click', () => selectPatchDetail(idx));
    gridEl.appendChild(btn);
  });
}

function paintPatchChannel(cvs, patchIdx, ch) {
  const patch = state.patchesPkg.patches[patchIdx];
  if (!patch) return;
  cvs.width = 64;
  cvs.height = 64;
  const ctx = cvs.getContext('2d');
  const img = ctx.createImageData(64, 64);
  const px = img.data;

  if (ch === 5 || ch === 6) {
    const src = ch === 5 ? patch.label : patch.channels[2];
    for (let i = 0; i < 4096; i++) {
      const p = i * 4;
      if (ch === 5) {
        const lbl = src[i];
        if (lbl === -1) {
          px[p + 3] = 0;
        } else if (lbl === 0) {
          px[p] = 18;
          px[p + 1] = 28;
          px[p + 2] = 44;
          px[p + 3] = 255;
        } else {
          px[p] = 183;
          px[p + 1] = 156;
          px[p + 2] = 98;
          px[p + 3] = 255;
        }
      } else {
        const lblOrig = patch.label[i];
        const v = src[i];
        if (lblOrig === -1 || !Number.isFinite(v)) {
          px[p + 3] = 0;
        } else if (v > state.patchThreshold) {
          px[p] = 183;
          px[p + 1] = 156;
          px[p + 2] = 98;
          px[p + 3] = 255;
        } else {
          px[p] = 18;
          px[p + 1] = 28;
          px[p + 2] = 44;
          px[p + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return;
  }

  const data = patch.channels[ch];
  const ranges = [
    [-30, 0],
    [-30, 0],
    [0, 3],
    [-0.6, 0.6],
    [15, 35],
  ];
  const [vmin, vmax] = ranges[ch] || [0, 1];
  const ramp = ch === 2 ? colourRampRatio : ch === 3 ? colourRampNPD : colourRampBackscatter;
  paintGridToCanvas(cvs, data, 64, 64, ramp, vmin, vmax);
}

function selectPatchDetail(patchIdx) {
  state.selectedPatchIdx = patchIdx;
  const meta = state.patchesPkg.rows[patchIdx] || {};
  const sc = state.scenes.find((s) => s.id === state.patchesSceneId);

  document.querySelectorAll('.pl-thumb-btn').forEach((b, pos) => {
    b.classList.toggle('is-active', state.patchOrder[pos] === patchIdx);
  });

  const detailEl = document.getElementById('pl-detail');
  detailEl.innerHTML = '';

  const channels = [
    { ch: 0, title: 'LH (dB)' },
    { ch: 1, title: 'LV (dB)' },
    { ch: 2, title: 'PPR (LV/LH)' },
    { ch: 3, title: 'NPD' },
    { ch: 4, title: 'Incidence (deg)' },
    { ch: 5, title: 'Saved label (-1/0/1)' },
  ];

  channels.forEach(({ ch, title }) => {
    const card = document.createElement('div');
    card.className = 'pl-ch-card';
    const c = document.createElement('canvas');
    paintPatchChannel(c, patchIdx, ch);

    c.addEventListener('mousemove', (e) => {
      const rect = c.getBoundingClientRect();
      const px = Math.floor(((e.clientX - rect.left) / rect.width) * 64);
      const py = Math.floor(((e.clientY - rect.top) / rect.height) * 64);
      if (px < 0 || px >= 64 || py < 0 || py >= 64) return;
      const pi = py * 64 + px;
      const p = state.patchesPkg.patches[patchIdx];
      const lbl = p.label[pi];
      const lblTxt = lbl === -1 ? 'invalid (-1)' : lbl === 0 ? 'negative (0)' : 'positive (1)';
      document.getElementById('pl-hover-readout').textContent =
        `Pixel (${px}, ${py}) — LH: ${p.channels[0][pi]?.toFixed(2)} dB | LV: ${p.channels[1][pi]?.toFixed(2)} dB | PPR: ${p.channels[2][pi]?.toFixed(3)} | NPD: ${p.channels[3][pi]?.toFixed(3)} | Inc: ${p.channels[4][pi]?.toFixed(1)}° | Saved label: ${lblTxt}`;
    });

    const lbl = document.createElement('div');
    lbl.className = 'pl-ch-title';
    lbl.textContent = title;
    card.append(c, lbl);
    detailEl.appendChild(card);
  });

  // Live relabel channel
  const liveCard = document.createElement('div');
  liveCard.className = 'pl-ch-card';
  const liveCvs = document.createElement('canvas');
  liveCvs.id = 'pl-live-relabel';
  paintPatchChannel(liveCvs, patchIdx, 6);
  const liveLbl = document.createElement('div');
  liveLbl.className = 'pl-ch-title';
  liveLbl.id = 'pl-live-label';
  liveLbl.textContent = `Demo relabel (PPR > ${state.patchThreshold.toFixed(2)})`;
  liveCard.append(liveCvs, liveLbl);
  detailEl.appendChild(liveCard);

  if (typeof state._updatePatchDemoReadout === 'function') {
    state._updatePatchDemoReadout();
  }

  const coordsText =
    sc && sc.georef_ok && Number.isFinite(meta.centre_lat_deg)
      ? `${meta.centre_lat_deg.toFixed(4)}°, ${meta.centre_lon_deg.toFixed(3)}°`
      : 'georeference unverified';

  document.getElementById('pl-meta-summary').innerHTML = `
    <strong>Patch #${meta.patch_index ?? patchIdx}</strong> &middot;
    Stack row/col: (${meta.row ?? '—'}, ${meta.col ?? '—'}) &middot;
    Valid: ${((meta.valid_fraction ?? 0) * 100).toFixed(1)}% &middot;
    Positive: ${((meta.positive_fraction ?? 0) * 100).toFixed(1)}% &middot;
    Centre: ${coordsText}
  `;
}

// ---------------------------------------------------------------------------
// 4. CALCULATOR TAB (PPR linear demo + NPD linear demo + Scene dB calculator)
// ---------------------------------------------------------------------------

function initCalculatorTab() {
  // B. Interactive PPR Calculator (linear power)
  const pprLh = document.getElementById('calc-ppr-lh');
  const pprLv = document.getElementById('calc-ppr-lv');
  const pprOut = document.getElementById('calc-ppr-out');
  const pprFill = document.getElementById('calc-ppr-fill');
  const pprMsg = document.getElementById('calc-ppr-msg');

  const updatePPRDemo = () => {
    const lh = parseFloat(pprLh.value);
    const lv = parseFloat(pprLv.value);
    if (!(lh > 0) || !(lv >= 0)) {
      pprOut.textContent = 'Enter LH > 0';
      return;
    }
    const ppr = lv / lh;
    pprOut.textContent = ppr.toFixed(3);
    pprFill.style.width = `${Math.max(0, Math.min(100, (ppr / 2.5) * 100))}%`;
    pprMsg.textContent =
      ppr > 1.2
        ? 'LV power exceeds LH power noticeably (higher depolarisation proxy ratio).'
        : ppr >= 0.9
        ? 'LV and LH power are close in magnitude (moderate proxy ratio).'
        : 'LH power dominates over LV power (lower depolarisation proxy ratio).';
  };
  pprLh.addEventListener('input', updatePPRDemo);
  pprLv.addEventListener('input', updatePPRDemo);
  document.getElementById('calc-ppr-reset').addEventListener('click', () => {
    pprLh.value = '63';
    pprLv.value = '60';
    updatePPRDemo();
  });
  updatePPRDemo();

  // C. Interactive NPD Calculator (linear power)
  const npdLh = document.getElementById('calc-npd-lh');
  const npdLv = document.getElementById('calc-npd-lv');
  const npdOut = document.getElementById('calc-npd-out');
  const npdMark = document.getElementById('calc-npd-marker');
  const npdMsg = document.getElementById('calc-npd-msg');

  const updateNPDDemo = () => {
    const lh = parseFloat(npdLh.value);
    const lv = parseFloat(npdLv.value);
    if (!(lh >= 0) || !(lv >= 0) || lh + lv === 0) {
      npdOut.textContent = 'Enter LH + LV > 0';
      return;
    }
    const npd = (lh - lv) / (lh + lv);
    npdOut.textContent = npd.toFixed(3);
    npdMark.style.left = `${((npd + 1) / 2) * 100}%`;
    npdMsg.textContent =
      npd > 0.05
        ? 'Positive sign: LH power exceeds LV power.'
        : npd < -0.05
        ? 'Negative sign: LV power exceeds LH power.'
        : 'Near zero: LH and LV powers are nearly balanced.';
  };
  npdLh.addEventListener('input', updateNPDDemo);
  npdLv.addEventListener('input', updateNPDDemo);
  document.getElementById('calc-npd-reset').addEventListener('click', () => {
    npdLh.value = '100';
    npdLv.value = '40';
    updateNPDDemo();
  });
  updateNPDDemo();

  // Scene dB Threshold Calculator
  const sceneSel = document.getElementById('calc-scene-select');
  sceneSel.innerHTML = state.scenes
    .map((s) => `<option value="${s.id}">${formatSceneLabel(s)} — thr ${s.threshold_ppr.toFixed(3)}</option>`)
    .join('');

  const dbLh = document.getElementById('calc-db-lh');
  const dbLv = document.getElementById('calc-db-lv');

  const updateSceneCalc = () => {
    const sc = state.scenes.find((s) => s.id === sceneSel.value) || state.scenes[0];
    const lhDb = parseFloat(dbLh.value);
    const lvDb = parseFloat(dbLv.value);
    if (!sc || !Number.isFinite(lhDb) || !Number.isFinite(lvDb)) return;

    const pLH = Math.pow(10, lhDb / 10);
    const pLV = Math.pow(10, lvDb / 10);
    const ppr = pLV / pLH;
    const npd = (pLH - pLV) / (pLH + pLV);
    const thr = sc.threshold_ppr;
    const isPos = ppr > thr;
    const minAbsNpd = Math.abs((1 - thr) / (1 + thr));

    document.getElementById('calc-r-ppr').textContent = ppr.toFixed(5);
    document.getElementById('calc-r-npd').textContent = npd.toFixed(5);
    document.getElementById('calc-r-thr').textContent = thr.toFixed(5);
    const verd = document.getElementById('calc-r-verdict');
    verd.textContent = isPos ? 'Proxy-positive (PPR > threshold)' : 'Proxy-negative (PPR <= threshold)';
    verd.style.color = isPos ? 'var(--color-gold)' : 'var(--color-ice)';
    document.getElementById('calc-r-minnpd').textContent = minAbsNpd.toFixed(5);

    document.getElementById('calc-scene-explain').textContent =
      thr > 1.3
        ? `Because this scene's Otsu threshold is ${thr.toFixed(3)} (> 1.3), every proxy-positive pixel is constrained to |NPD| >= ${minAbsNpd.toFixed(3)}. The |NPD| < 0.13 DOP-compatible band can never be satisfied here.`
        : `With threshold ${thr.toFixed(3)}, minimum |NPD| for positives is ${minAbsNpd.toFixed(3)}, so some positive pixels fall inside |NPD| < 0.13.`;
  };

  sceneSel.addEventListener('change', updateSceneCalc);
  dbLh.addEventListener('input', updateSceneCalc);
  dbLv.addEventListener('input', updateSceneCalc);
  updateSceneCalc();
}

// ---------------------------------------------------------------------------
// 5. QUALITY, FIXES, BANDS TABS
// ---------------------------------------------------------------------------

function initQualityTab() {
  const passN = state.audits.filter((a) => a.status === 'PASS').length;
  const warnN = state.audits.filter((a) => a.status === 'WARN').length;
  const failN = state.audits.filter((a) => a.status === 'FAIL').length;
  const geoVerifiedN = state.scenes.filter((s) => s.georef_ok).length;
  const geoUnverifiedN = state.scenes.length - geoVerifiedN;

  const cardsEl = document.getElementById('q-status-cards');
  if (cardsEl) {
    cardsEl.innerHTML = `
      <div class="pp-status-card pp-status-card--pass">
        <div style="font-size:0.8125rem;color:var(--color-ice);font-weight:600">PASSED · INTEGRITY</div>
        <strong style="font-size:1.125rem;display:block;margin:0.2rem 0">${state.integrity ? `${state.integrity.md5_ok}/${state.integrity.files}` : '42/42'} MD5 &amp; Size</strong>
        <p style="margin:0;font-size:0.875rem;color:var(--color-silver)">All PDS4 source files matched XML records (${passN}/${state.audits.length} audit checks passed).</p>
      </div>
      <div class="pp-status-card pp-status-card--warn">
        <div style="font-size:0.8125rem;color:var(--color-gold);font-weight:600">UNVERIFIED · GEOMETRY</div>
        <strong style="font-size:1.125rem;display:block;margin:0.2rem 0">${geoVerifiedN} Verified / ${geoUnverifiedN} Unverified</strong>
        <p style="margin:0;font-size:0.875rem;color:var(--color-silver)">${warnN} geometry warning: two L-band scenes (104.1°, 77.2°) and S-band (0.030°) have hidden lat/lon.</p>
      </div>
      <div class="pp-status-card pp-status-card--unavail">
        <div style="font-size:0.8125rem;color:var(--color-clay);font-weight:600">UNAVAILABLE · PHASE &amp; PERSISTENCE</div>
        <strong style="font-size:1.125rem;display:block;margin:0.2rem 0">Amplitude-only / Not attached</strong>
        <p style="margin:0;font-size:0.875rem;color:var(--color-silver)">True CPR/DOP (Stokes phase) and cross-scene persistence metrics are unavailable in this export.</p>
      </div>
    `;
  }

  if (state.integrity) {
    document.getElementById('q-integrity-summary').textContent =
      `${state.integrity.files} files verified against PDS4 XML metadata: ${state.integrity.size_ok}/${state.integrity.files} sizes matched, ${state.integrity.md5_ok}/${state.integrity.files} MD5 hashes matched (${state.integrity.failures} failures).`;
    document.getElementById('q-integrity-tbody').innerHTML = (state.integrity.rows || [])
      .map(
        (r) => `
      <tr>
        <td>${r.acquisition}</td>
        <td>${r.role}</td>
        <td class="mono">${r.filename}</td>
        <td class="num">${(r.size_bytes / 1e6).toFixed(2)} MB</td>
        <td>${r.size_match ? 'Match' : 'Mismatch'}</td>
        <td>${r.md5_match ? 'Match' : 'Mismatch'}</td>
      </tr>
    `
      )
      .join('');
  }

  const renderAudits = () => {
    const filtered = state.audits.filter((a) => state.auditFilter === 'ALL' || a.status === state.auditFilter);
    document.getElementById('q-audit-tbody').innerHTML = filtered
      .map((a) => {
        const cls =
          a.status === 'PASS'
            ? 'badge-status-pass'
            : a.status === 'WARN'
            ? 'badge-status-warn'
            : 'badge-status-fail';
        return `
          <tr>
            <td>${a.check}</td>
            <td><span class="badge ${cls}">${a.status}</span></td>
            <td style="color:var(--color-silver)">${a.detail || '—'}</td>
          </tr>
        `;
      })
      .join('');
  };

  document.getElementById('q-audit-summary').textContent =
    `${state.audits.length} automated checks run: ${passN} passed, ${warnN} warning, ${failN} failed.`;

  document.querySelectorAll('.q-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.auditFilter = btn.dataset.status;
      document.querySelectorAll('.q-filter-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderAudits();
    });
  });
  renderAudits();

  // Georeference & patch stats tables
  document.getElementById('q-georef-tbody').innerHTML = state.scenes
    .map(
      (s) => `
    <tr>
      <td>${getSceneDateTime(s)}</td>
      <td>${s.band}-band (${s.pixel_m} m)</td>
      <td>${s.role}</td>
      <td><span class="badge ${s.georef_ok ? 'badge-georef-ok' : 'badge-unverified'}">${s.georef_ok ? 'Verified' : 'Georeference unverified'}</span></td>
      <td class="num">${s.georef_corner_error_deg !== undefined ? s.georef_corner_error_deg.toFixed(4) + '°' : '—'}</td>
    </tr>
  `
    )
    .join('');

  document.getElementById('q-patches-tbody').innerHTML = state.scenes
    .map(
      (s) => `
    <tr>
      <td>${getSceneDateTime(s)}</td>
      <td class="num">${(s.n_patches || 0).toLocaleString()}</td>
      <td class="num">${((s.pos_frac_quantiles?.p05 || 0) * 100).toFixed(1)}%</td>
      <td class="num">${((s.pos_frac_quantiles?.p50 || 0) * 100).toFixed(1)}%</td>
      <td class="num">${((s.pos_frac_quantiles?.p95 || 0) * 100).toFixed(1)}%</td>
      <td class="num">${s.patches_majority_positive ?? 0}</td>
    </tr>
  `
    )
    .join('');
}

function initFixesAndBandsTabs() {
  document.getElementById('pp-fixes-list').innerHTML = state.fixes
    .map(
      (f, i) => `
    <div class="pp-fix-item">
      <h3>${i + 1}. ${f.title}</h3>
      <p><strong>Problem:</strong> ${f.problem}</p>
      <p style="color:var(--color-gold);margin-bottom:0"><strong>Fix:</strong> ${f.fix}</p>
    </div>
  `
    )
    .join('');

  const b = state.bandDef || {};
  const stackBands = Object.entries(b.stack_tif_bands || {});
  const patchArrays = Object.entries(b.patch_arrays || {});
  document.getElementById('pp-bands-content').innerHTML = `
    ${state.pkgSummary ? `<p style="color:var(--color-moon)">Full preprocessed archive: <strong>${state.pkgSummary.files} files (${state.pkgSummary.total_gb.toFixed(1)} GB)</strong>. Only 128 m summary grids, 80 sample patches per scene, and quicklooks are bundled into the website.</p>` : ''}
    <h3>6-Band GeoTIFF stack specification</h3>
    <div class="table-wrap"><table class="data-table">
      <thead><tr><th>Band</th><th>Definition</th></tr></thead>
      <tbody>${stackBands.map(([k, v]) => `<tr><td class="mono">${k}</td><td>${v}</td></tr>`).join('')}</tbody>
    </table></div>
    <h3 style="margin-top:1.5rem">Patch array layout</h3>
    <div class="table-wrap"><table class="data-table">
      <thead><tr><th>File</th><th>Format and contents</th></tr></thead>
      <tbody>${patchArrays.map(([k, v]) => `<tr><td class="mono">${k}</td><td>${v}</td></tr>`).join('')}</tbody>
    </table></div>
    <p style="margin-top:1rem;color:var(--color-silver)"><strong>Label rule:</strong> ${b.label_definition || ''}</p>
    <p style="color:var(--color-tertiary)">${b.limitation || ''}</p>
  `;
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

async function boot() {
  await initPage({ page: 'preprocessing' });
  parseInitialHash();

  document.querySelectorAll('.pp-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });

  window.addEventListener('hashchange', () => {
    parseInitialHash();
    activateTab(state.activeTab);
  });

  const mainEl = document.getElementById('pp-main');
  try {
    const [scenes, integrity, audits, labelDiag, bandDef, fixes, pkgSummary] = await Promise.all([
      loadScenes(),
      fetchJson('preprocessing/integrity.json'),
      fetchJson('preprocessing/audit_checks.json'),
      fetchJson('preprocessing/label_diagnostics.json'),
      fetchJson('preprocessing/band_definition.json'),
      fetchJson('preprocessing/fixes_timeline.json'),
      fetchJson('preprocessing/package_summary.json'),
    ]);

    state.scenes = scenes;
    state.integrity = integrity;
    state.audits = Array.isArray(audits) ? audits : (audits?.rows || []);
    state.labelDiag = labelDiag;
    state.bandDef = bandDef;
    state.fixes = fixes;
    state.pkgSummary = pkgSummary;

    if (window.location.hash.includes('thr=') || window.location.hash.includes('threshold=')) {
      state._hashThresholdUsed = true;
    }

    initOverviewTab();
    initExplorerTab();
    initPatchesTab();
    initCalculatorTab();
    initQualityTab();
    initFixesAndBandsTabs();

    activateTab(state.activeTab);
  } catch (err) {
    showPageError(mainEl, 'Failed to load preprocessing datasets', err, assetUrl('preprocessing/scenes.json'));
  }
}

boot();
