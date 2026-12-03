/**
 * Model 1: Radar-Proxy Candidate Screening module.
 * Powers pages/model1.html sections:
 *   #summary, #experiments, #results, #reality-checks,
 *   #candidate-map, #calibration, #limitations, #downloads
 */

import { initPage, showPageError } from './nav.js';
import {
  assetUrl,
  rootUrl,
  fetchJson,
  fetchText,
  loadManifest,
  loadGrid,
  cellToMetres,
  metresToLatLon,
  colourRampRatio,
  renderMarkdown,
} from './data.js';

const TEST_SCENE_ID = 'ch2_sar_ncxl_20251003t123305739';

const mState = {
  expOverview: [],
  metrics: [],
  trainingHist: {},
  expMeta: {},
  calib: {},
  reality: {},
  candSummary: {},
  craters: {},
  persistence: {},
  selftests: [],
  config: {},
  labelSettings: {},
  fixes: [],
  imagesIndex: {},
  showOriginalVerdict: false,
  mapLayer: 'score',
  mapManifest: null,
  scoreGrid: null,
  rciGrid: null,
};

// ---------------------------------------------------------------------------
// Tooltip helper for interactive charts
// ---------------------------------------------------------------------------

function getChartTooltip() {
  let tip = document.getElementById('m1-chart-tooltip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'm1-chart-tooltip';
    tip.className = 'tooltip';
    tip.hidden = true;
    document.body.appendChild(tip);
  }
  return tip;
}

function positionTooltip(tip, clientX, clientY, html) {
  tip.innerHTML = html;
  tip.hidden = false;
  const x = Math.min(window.innerWidth - 260, clientX + 14);
  const y = Math.max(12, clientY - 14);
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}

// ---------------------------------------------------------------------------
// 1. Summary & Experiments
// ---------------------------------------------------------------------------

function renderSummary() {
  const box = document.getElementById('m1-persistence-box');
  if (mState.persistence && mState.persistence.available === false) {
    box.innerHTML = `
      <strong>Multi-temporal persistence: Not run in this version</strong>
      <p style="color:var(--color-silver);margin:0.35rem 0 0">${mState.persistence.note || 'Cross-scene persistence outputs were not attached in this version.'}</p>
    `;
  } else {
    box.innerHTML = '<strong>Multi-temporal persistence</strong><p>Results available in persistence.json.</p>';
  }
}

function renderExperiments() {
  const detailsCont = document.getElementById('m1-exp-details');
  const testMetricsAll = {};
  for (const row of mState.metrics) {
    if (row.subset === 'all') testMetricsAll[row.experiment] = row;
  }

  const splitDesc = 'Train: 2025-09-19 & three 2025-11-06 scenes · Validation: 2025-10-16 · Test: 2025-10-03';
  const notesByExp = {
    'emulate-pixel': {
      badge: '<span class="badge badge-status-muted">Sanity check</span>',
      limitation: 'Target label is computed deterministically from the input log PPR margin, so high AP confirms code execution rather than ice prediction.',
      retained: 'Not retained as a predictor; serves strictly as an automated pipeline verification benchmark.',
    },
    'blind-region': {
      badge: '<span class="badge badge-clay">Collapsed</span>',
      limitation: 'Predicts almost all pixels positive (test recall 0.9970, precision = prevalence 0.1703, validation F1 frozen at 0.6191 across 12 epochs).',
      retained: 'Not retained due to complete threshold/class collapse.',
    },
    'gbm-pixel': {
      badge: '<span class="badge badge-status-pass">Retained (candidate map)</span>',
      limitation: 'Relying heavily on LH local deviation (58.3% split gain) means high scores correlate strongly with dark/low-LH shadow speckle and denominator effects.',
      retained: 'Retained as the only learned model scoring above random and above per-pixel LH+incidence baseline; generated the 2025-10-03 candidate map.',
    },
    'gbm-region': {
      badge: '<span class="badge badge-status-muted">Random level</span>',
      limitation: '7×7 region-averaged proxy target removes single-pixel speckle, causing test AP (0.1712) to drop to random prevalence (0.1703, lift 1.0x).',
      retained: 'Not retained for mapping; reveals that spatial smoothing eliminates the pixel-level predictability.',
    },
  };

  detailsCont.innerHTML = mState.expOverview
    .map((exp, idx) => {
      const m = testMetricsAll[exp.id] || {};
      const info = notesByExp[exp.id] || { badge: '', limitation: '', retained: '' };
      return `
        <details class="m1-exp-accordion" ${idx === 2 ? 'open' : ''}>
          <summary>
            <div style="display:flex;align-items:center;gap:0.75rem;flex-wrap:wrap">
              <strong style="font-family:var(--font-serif);font-size:1.0625rem;color:var(--color-moon)">${exp.id}</strong>
              ${info.badge}
            </div>
            <span style="color:var(--color-silver);font-size:0.875rem">${exp.purpose}</span>
          </summary>
          <div class="m1-exp-body">
            <div class="m1-kv-grid">
              <div><span>Inputs</span><strong>${exp.inputs}</strong></div>
              <div><span>Target label</span><strong>${exp.label}</strong></div>
              <div><span>Evaluation split</span><strong>${splitDesc}</strong></div>
              <div><span>Test AP [95% CI] / Lift</span><strong>${m.AP !== undefined ? `${m.AP.toFixed(4)} [${m.AP_CI95}] (${m.lift_vs_random.toFixed(1)}×)` : '—'}</strong></div>
              <div><span>F1 / Precision / Recall</span><strong>${m.F1 !== undefined ? `${m.F1.toFixed(4)} / ${m.precision.toFixed(4)} / ${m.recall.toFixed(4)}` : '—'}</strong></div>
              <div><span>Corrected verdict</span><strong style="color:var(--color-gold)">${m.verdict_corrected || '—'}</strong></div>
            </div>
            <p style="margin:0.75rem 0 0.35rem;color:var(--color-silver)"><strong>Limitations:</strong> ${info.limitation}</p>
            <p style="margin:0;color:var(--color-ice)"><strong>Disposition:</strong> ${info.retained}</p>
          </div>
        </details>
      `;
    })
    .join('');

  // Metrics Table with toggle
  const tbody = document.getElementById('m1-metrics-tbody');
  const toggleBtn = document.getElementById('m1-verdict-toggle');
  const thVerdict = document.getElementById('m1-th-verdict');

  const drawTable = () => {
    thVerdict.textContent = mState.showOriginalVerdict ? 'Original notebook verdict' : 'Corrected verdict';
    tbody.innerHTML = mState.metrics
      .map((m) => {
        const verdict = mState.showOriginalVerdict ? m.verdict_original_notebook : m.verdict_corrected;
        const isCollapsed = !mState.showOriginalVerdict && verdict.includes('COLLAPSED');
        const verdictColor = isCollapsed
          ? 'var(--color-clay)'
          : !mState.showOriginalVerdict && verdict.includes('Beats')
          ? 'var(--color-gold)'
          : 'var(--color-moon)';
        return `
          <tr>
            <td style="font-weight:600">${m.experiment}</td>
            <td>${m.subset}</td>
            <td class="num">${(m.positive_rate * 100).toFixed(2)}%</td>
            <td class="num">${m.AP.toFixed(4)} (${m.AP_CI95})</td>
            <td class="num" style="color:var(--color-gold)">${m.lift_vs_random.toFixed(1)}×</td>
            <td class="num">${m.per_pixel_baseline_AP.toFixed(4)}</td>
            <td class="num">${m.F1.toFixed(4)}</td>
            <td class="num">${m.precision.toFixed(4)}</td>
            <td class="num">${m.recall.toFixed(4)}</td>
            <td class="num">${m.ECE !== null ? m.ECE.toFixed(4) : '—'}</td>
            <td style="color:${verdictColor}">${verdict}</td>
          </tr>
        `;
      })
      .join('');
  };

  toggleBtn.addEventListener('click', () => {
    mState.showOriginalVerdict = !mState.showOriginalVerdict;
    toggleBtn.classList.toggle('is-active', mState.showOriginalVerdict);
    toggleBtn.setAttribute('aria-pressed', String(mState.showOriginalVerdict));
    toggleBtn.textContent = mState.showOriginalVerdict ? 'Show corrected verdict' : 'Show original notebook verdict';
    drawTable();
  });

  drawTable();
}

// ---------------------------------------------------------------------------
// 2. Results & Charts (Interactive with axes, units, legends, tooltips)
// ---------------------------------------------------------------------------

function drawInteractiveHistoryChart(canvasId, historyData, titleText) {
  const cvs = document.getElementById(canvasId);
  if (!cvs || !Array.isArray(historyData) || historyData.length === 0) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = cvs.clientWidth || 440;
  const cssH = 240;
  cvs.width = cssW * dpr;
  cvs.height = cssH * dpr;

  const ctx = cvs.getContext('2d');
  ctx.scale(dpr, dpr);

  const pad = { top: 20, right: 20, bottom: 40, left: 52 };
  const pW = cssW - pad.left - pad.right;
  const pH = cssH - pad.top - pad.bottom;

  ctx.fillStyle = '#0c1422';
  ctx.fillRect(0, 0, cssW, cssH);

  // Horizontal grid + Y ticks (0.0 .. maxY)
  const maxLoss = Math.max(...historyData.map((d) => d.loss), 1.0);
  const maxY = Math.max(1.0, Math.ceil(maxLoss * 10) / 10);

  ctx.strokeStyle = 'rgba(85,103,125,0.3)';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#b9bec4';
  ctx.font = '12px Inter, sans-serif';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const val = (maxY * (4 - i)) / 4;
    const y = pad.top + (pH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + pW, y);
    ctx.stroke();
    ctx.fillText(val.toFixed(2), pad.left - 6, y + 4);
  }

  // Axis labels
  ctx.save();
  ctx.translate(14, pad.top + pH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#8d98a5';
  ctx.fillText('Loss / Score', 0, 0);
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#8d98a5';
  ctx.fillText('Training epoch', pad.left + pW / 2, cssH - 6);

  const n = historyData.length;
  const xAt = (idx) => (n === 1 ? pad.left + pW / 2 : pad.left + (idx / (n - 1)) * pW);
  const yAt = (val) => pad.top + pH - (val / maxY) * pH;

  // X ticks
  ctx.fillStyle = '#b9bec4';
  historyData.forEach((d, i) => {
    if (n <= 6 || i === 0 || i === n - 1 || i % 2 === 1) {
      ctx.fillText(String(d.epoch), xAt(i), pad.top + pH + 16);
    }
  });

  const drawSeries = (key, color, dash = []) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(dash);
    ctx.beginPath();
    historyData.forEach((d, i) => {
      const x = xAt(i);
      const y = yAt(d[key]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = color;
    historyData.forEach((d, i) => {
      ctx.beginPath();
      ctx.arc(xAt(i), yAt(d[key]), 3, 0, Math.PI * 2);
      ctx.fill();
    });
  };

  drawSeries('loss', '#b79c62');
  drawSeries('val_ap', '#d3dfe3');
  drawSeries('val_f1', '#b8786a', [5, 3]);

  // Interactive hover tooltip
  const tip = getChartTooltip();
  cvs.addEventListener('mousemove', (e) => {
    const rect = cvs.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < n; i++) {
      const dist = Math.abs(mx - xAt(i));
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    const d = historyData[bestIdx];
    positionTooltip(
      tip,
      e.clientX,
      e.clientY,
      `<div class="tooltip-title">${titleText} — Epoch ${d.epoch}</div>
       <div class="tooltip-row"><span class="tooltip-key">Training loss</span><span class="tooltip-val">${d.loss.toFixed(4)}</span></div>
       <div class="tooltip-row"><span class="tooltip-key">Val AP</span><span class="tooltip-val">${d.val_ap.toFixed(4)}</span></div>
       <div class="tooltip-row"><span class="tooltip-key">Val F1</span><span class="tooltip-val">${d.val_f1.toFixed(4)}</span></div>
       <div class="tooltip-row"><span class="tooltip-key">Val prevalence</span><span class="tooltip-val">${(d.val_prev * 100).toFixed(1)}%</span></div>`
    );
  });
  cvs.addEventListener('mouseleave', () => {
    tip.hidden = true;
  });
}

function drawFeatureImportanceChart() {
  const cvs = document.getElementById('m1-cvs-features');
  const imp = mState.expMeta?.['gbm-pixel']?.importance;
  if (!cvs || !imp) return;

  const sorted = Object.entries(imp).sort((a, b) => b[1] - a[1]);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = cvs.clientWidth || 500;
  const cssH = 340;
  cvs.width = cssW * dpr;
  cvs.height = cssH * dpr;

  const ctx = cvs.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#0c1422';
  ctx.fillRect(0, 0, cssW, cssH);

  const pad = { top: 16, right: 54, bottom: 34, left: 112 };
  const pW = cssW - pad.left - pad.right;
  const pH = cssH - pad.top - pad.bottom;
  const rowH = pH / sorted.length;
  const maxVal = sorted[0][1];

  ctx.font = '12px Inter, sans-serif';
  sorted.forEach(([name, val], i) => {
    const y = pad.top + i * rowH;
    ctx.fillStyle = '#ece8de';
    ctx.textAlign = 'right';
    ctx.fillText(name, pad.left - 8, y + rowH * 0.68);

    const barW = (val / maxVal) * pW;
    ctx.fillStyle = i === 0 ? '#b79c62' : '#55677d';
    ctx.fillRect(pad.left, y + 3, Math.max(barW, 2), rowH - 6);

    ctx.fillStyle = '#b9bec4';
    ctx.textAlign = 'left';
    ctx.fillText(`${(val * 100).toFixed(1)}%`, pad.left + barW + 6, y + rowH * 0.68);
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#8d98a5';
  ctx.fillText('Relative split gain share (%) across 13 LH-context features', pad.left + pW / 2, cssH - 8);

  const tip = getChartTooltip();
  cvs.addEventListener('mousemove', (e) => {
    const rect = cvs.getBoundingClientRect();
    const my = e.clientY - rect.top;
    const idx = Math.floor((my - pad.top) / rowH);
    if (idx < 0 || idx >= sorted.length) {
      tip.hidden = true;
      return;
    }
    const [name, val] = sorted[idx];
    positionTooltip(
      tip,
      e.clientX,
      e.clientY,
      `<div class="tooltip-title">${name}</div>
       <div class="tooltip-row"><span class="tooltip-key">Split gain share</span><span class="tooltip-val">${(val * 100).toFixed(2)}%</span></div>`
    );
  });
  cvs.addEventListener('mouseleave', () => {
    tip.hidden = true;
  });
}

function drawCalibrationChart() {
  const cvs = document.getElementById('m1-cvs-calib');
  const lut = mState.calib?.['emulate-pixel']?.lut;
  if (!cvs || !Array.isArray(lut)) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = cvs.clientWidth || 480;
  const cssH = 290;
  cvs.width = cssW * dpr;
  cvs.height = cssH * dpr;

  const ctx = cvs.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#0c1422';
  ctx.fillRect(0, 0, cssW, cssH);

  const pad = { top: 20, right: 24, bottom: 42, left: 56 };
  const pW = cssW - pad.left - pad.right;
  const pH = cssH - pad.top - pad.bottom;

  ctx.strokeStyle = 'rgba(85,103,125,0.3)';
  ctx.fillStyle = '#b9bec4';
  ctx.font = '12px Inter, sans-serif';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const v = (4 - i) * 0.25;
    const y = pad.top + (pH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + pW, y);
    ctx.stroke();
    ctx.fillText(v.toFixed(2), pad.left - 6, y + 4);
  }
  ctx.textAlign = 'center';
  for (let i = 0; i <= 4; i++) {
    const v = i * 0.25;
    const x = pad.left + (pW * i) / 4;
    ctx.fillText(v.toFixed(2), x, pad.top + pH + 16);
  }

  ctx.fillStyle = '#8d98a5';
  ctx.fillText('Model raw score (normalised 0.0 – 1.0)', pad.left + pW / 2, cssH - 6);
  ctx.save();
  ctx.translate(15, pad.top + pH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('Calibrated empirical rate', 0, 0);
  ctx.restore();

  // Diagonal ideal calibration line
  ctx.strokeStyle = '#8d98a5';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(pad.left, pad.top + pH);
  ctx.lineTo(pad.left + pW, pad.top);
  ctx.stroke();
  ctx.setLineDash([]);

  // LUT curve
  ctx.strokeStyle = '#b79c62';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let i = 0; i < lut.length; i += 4) {
    const x = pad.left + (i / (lut.length - 1)) * pW;
    const y = pad.top + pH - lut[i] * pH;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const tip = getChartTooltip();
  cvs.addEventListener('mousemove', (e) => {
    const rect = cvs.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const t = Math.max(0, Math.min(1, (mx - pad.left) / pW));
    const idx = Math.round(t * (lut.length - 1));
    positionTooltip(
      tip,
      e.clientX,
      e.clientY,
      `<div class="tooltip-title">Calibration lookup</div>
       <div class="tooltip-row"><span class="tooltip-key">Score bin</span><span class="tooltip-val">${t.toFixed(3)}</span></div>
       <div class="tooltip-row"><span class="tooltip-key">LUT output</span><span class="tooltip-val">${lut[idx].toFixed(4)}</span></div>`
    );
  });
  cvs.addEventListener('mouseleave', () => {
    tip.hidden = true;
  });
}

function renderResultsExtra() {
  drawInteractiveHistoryChart('m1-cvs-emulate', mState.trainingHist['emulate-pixel'], 'emulate-pixel');
  drawInteractiveHistoryChart('m1-cvs-blind', mState.trainingHist['blind-region'], 'blind-region');
  drawFeatureImportanceChart();
  drawCalibrationChart();

  document.getElementById('m1-pr-img').src = assetUrl('model/pr_curve.png');

  // Self-tests
  const stBody = document.getElementById('m1-selftests-tbody');
  const passCount = mState.selftests.filter((t) => t.status === 'PASS').length;
  document.getElementById('m1-selftests-summary').textContent =
    `${passCount} of ${mState.selftests.length} unit tests passed in model pipeline.`;
  stBody.innerHTML = mState.selftests
    .map(
      (t) => `
    <tr>
      <td>${t.test}</td>
      <td><span class="badge badge-status-pass">${t.status}</span></td>
      <td style="color:var(--color-silver)">${t.detail || '—'}</td>
    </tr>
  `
    )
    .join('');

  // Config & settings
  const cfg = mState.config?.config || {};
  const ls = mState.labelSettings || {};
  document.getElementById('m1-config-grid').innerHTML = `
    <div><span>Train / Val / Test split</span><strong>Train: ${(cfg.split_dates?.train || []).join(', ')} · Val: ${(cfg.split_dates?.val || []).join(', ')} · Test: ${(cfg.split_dates?.test || []).join(', ')}</strong></div>
    <div><span>Batch / Patches per epoch / Epochs</span><strong>${cfg.batch} / ${(cfg.n_per_epoch || 0).toLocaleString()} / ${cfg.epochs} (patience ${cfg.patience})</strong></div>
    <div><span>Optimizer / EMA / Seed</span><strong>LR ${cfg.lr}, WD ${cfg.weight_decay}, EMA ${cfg.ema_decay}, Seed ${cfg.seed}</strong></div>
    <div><span>Region window &amp; eval border</span><strong>${ls.region_window_px ?? cfg.region_window}×${ls.region_window_px ?? cfg.region_window} px · ${ls.interior_only || 'outer 6 px ignored'}</strong></div>
  `;
}

// ---------------------------------------------------------------------------
// 3. Reality Checks
// ---------------------------------------------------------------------------

function renderRealityChecks() {
  const rc = mState.reality;
  const skill = (ap, prev) => ((ap - prev) / (1 - prev)).toFixed(3);

  const nullTbody = document.getElementById('rc-null-tbody');
  nullTbody.innerHTML = (rc.null_test || [])
    .map(
      (r) => `
    <tr>
      <td>${r.label}</td>
      <td class="num">${(r.prevalence * 100).toFixed(2)}%</td>
      <td class="num">${r.AP.toFixed(4)}</td>
      <td class="num">${r.lift.toFixed(2)}×</td>
      <td class="num" style="color:var(--color-gold)">${skill(r.AP, r.prevalence)}</td>
    </tr>
  `
    )
    .join('');

  const ns = rc.null_shuffle || {};
  document.getElementById('rc-shuffle-note').textContent =
    `Label-shuffle test (${(ns.pixels || 0).toLocaleString()} pixels): observed AP ${ns.observed_AP?.toFixed(4)} vs mean shuffled AP ${ns.mean_shuffled_AP?.toFixed(4)} (p95 ${ns.p95_shuffled_AP?.toFixed(4)}). Note: ${ns.note || 'weak test'}.`;

  document.getElementById('rc-loso-tbody').innerHTML = (rc.loso || [])
    .map(
      (r) => `
    <tr>
      <td>${r.held_out}</td>
      <td class="num">${(r.prevalence * 100).toFixed(1)}%</td>
      <td class="num">${r.AP_all.toFixed(3)} (${r.lift_all.toFixed(2)}×)</td>
      <td class="num">${r.AP_no_incidence.toFixed(3)} (${r.lift_no_incidence.toFixed(2)}×)</td>
      <td><span class="badge ${r.georef === 'ok' ? 'badge-georef-ok' : 'badge-unverified'}">${r.georef === 'ok' ? 'Verified' : 'Georeference unverified'}</span></td>
    </tr>
  `
    )
    .join('');

  document.getElementById('rc-backscatter-tbody').innerHTML = (rc.backscatter || [])
    .map(
      (r) => `
    <tr>
      <td>${r.scene}</td>
      <td class="num">${r.corr_LH_LV.toFixed(3)}</td>
      <td class="num">${r.corr_LH_vs_ratio_dB.toFixed(3)}</td>
      <td class="num">${(r.pos_rate_darkest20 * 100).toFixed(1)}%</td>
      <td class="num">${(r.pos_rate_brightest20 * 100).toFixed(1)}%</td>
      <td class="num" style="color:var(--color-gold)">${(r.share_of_positives_in_darkest20 * 100).toFixed(1)}%</td>
    </tr>
  `
    )
    .join('');

  document.getElementById('rc-crater-tbody').innerHTML = (rc.crater || [])
    .map(
      (r) => `
    <tr>
      <td>${r.scene}</td>
      <td>${r.crater}</td>
      <td class="num">${r.patches_floor.toLocaleString()}</td>
      <td class="num">${(r.pos_rate_floor * 100).toFixed(1)}%</td>
      <td class="num">${(r.pos_rate_surroundings * 100).toFixed(1)}%</td>
      <td class="num">${r.ratio.toFixed(2)} [${r.ci_lo.toFixed(2)}–${r.ci_hi.toFixed(2)}]</td>
    </tr>
  `
    )
    .join('');

  const calSan = rc.calibration_sanity || {};
  document.getElementById('rc-calib-note').textContent =
    `Calibration sanity check across ${(calSan.valid_pixels || 0).toLocaleString()} valid cells: mean stored score = ${calSan.mean_stored_score_pct}% vs true proxy positive rate = ${calSan.true_proxy_positive_rate_pct}% (${calSan.pct_valid_pixels_score_ge_20?.toFixed(1)}% of valid pixels score >= 20%; lowest possible score = ${calSan.lowest_possible_score_pct}%).`;

  document.getElementById('rc-dop-note').textContent = rc.dop_note || '';

  document.getElementById('rc-fixes-timeline').innerHTML = mState.fixes
    .map(
      (f, i) => `
    <div style="padding:0.75rem 0;border-bottom:1px solid var(--color-hairline)">
      <strong style="color:var(--color-moon)">${i + 1}. ${f.title}</strong>
      <p style="margin:0.25rem 0;color:var(--color-silver)"><strong>Finding:</strong> ${f.finding}</p>
      <p style="margin:0;color:var(--color-gold)"><strong>Fix:</strong> ${f.fix}</p>
    </div>
  `
    )
    .join('');
}

// ---------------------------------------------------------------------------
// 4. Candidate Map, Craters & 12 Unordered Zones + 13 4m Crops
// ---------------------------------------------------------------------------

async function initCandidateMapPreview() {
  const cvs = document.getElementById('m1-map-canvas');
  const loading = document.getElementById('m1-map-loading');
  const errEl = document.getElementById('m1-map-error');

  try {
    mState.mapManifest = await loadManifest(TEST_SCENE_ID, 'model');
    const [scoreGrid, rciGrid] = await Promise.all([
      loadGrid(TEST_SCENE_ID, 'score', mState.mapManifest),
      loadGrid(TEST_SCENE_ID, 'rci', mState.mapManifest),
    ]);
    mState.scoreGrid = scoreGrid;
    mState.rciGrid = rciGrid;

    const drawMap = () => {
      const W = mState.mapManifest.grid_w;
      const H = mState.mapManifest.grid_h;
      cvs.width = W;
      cvs.height = H;
      const ctx = cvs.getContext('2d');
      const img = ctx.createImageData(W, H);
      const data = mState.mapLayer === 'score' ? mState.scoreGrid : mState.rciGrid;
      const vmin = mState.mapLayer === 'score' ? 58 : 0;
      const vmax = mState.mapLayer === 'score' ? 111 : 100;
      const span = vmax - vmin;
      const lut = colourRampRatio._lut;

      for (let i = 0; i < data.length; i++) {
        const v = data[i];
        const p = i * 4;
        if (!Number.isFinite(v)) {
          img.data[p + 3] = 0;
          continue;
        }
        const t = Math.max(0, Math.min(1, (v - vmin) / span));
        const li = Math.round(t * 255) * 4;
        img.data[p] = lut[li];
        img.data[p + 1] = lut[li + 1];
        img.data[p + 2] = lut[li + 2];
        img.data[p + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    };

    drawMap();
    loading.hidden = true;

    document.querySelectorAll('.m1-map-layer-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.m1-map-layer-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
        mState.mapLayer = btn.dataset.layer;
        drawMap();
      });
    });

    const testSceneObj = { id: TEST_SCENE_ID, georef_ok: true };
    cvs.addEventListener('mousemove', (e) => {
      const rect = cvs.getBoundingClientRect();
      const col = Math.floor(((e.clientX - rect.left) / rect.width) * mState.mapManifest.grid_w);
      const row = Math.floor(((e.clientY - rect.top) / rect.height) * mState.mapManifest.grid_h);
      if (col < 0 || col >= mState.mapManifest.grid_w || row < 0 || row >= mState.mapManifest.grid_h) return;
      const idx = row * mState.mapManifest.grid_w + col;
      const { x, y } = cellToMetres(row, col, mState.mapManifest);
      const ll = metresToLatLon(x, y, testSceneObj);
      const sc = mState.scoreGrid[idx];
      const rci = mState.rciGrid[idx];
      document.getElementById('m1-rd-cell').textContent = `${col}, ${row}`;
      document.getElementById('m1-rd-xy').textContent = `${Math.round(x)} m, ${Math.round(y)} m`;
      document.getElementById('m1-rd-latlon').textContent = ll ? `${ll.lat.toFixed(4)}°, ${ll.lon.toFixed(3)}°` : '—';
      document.getElementById('m1-rd-score').textContent = Number.isFinite(sc) ? sc.toFixed(0) : 'No data';
      document.getElementById('m1-rd-rci').textContent = Number.isFinite(rci) ? `${rci.toFixed(0)}%` : 'No data';
    });
  } catch (err) {
    loading.hidden = true;
    showPageError(errEl, 'Could not load 2025-10-03 candidate map binary', err, assetUrl(`model/grids/${TEST_SCENE_ID}/manifest.json`));
  }
}

function renderCandidateSummaryAndCraters() {
  const cs = mState.candSummary;
  const hp = cs.highest_scoring_pixel || {};
  document.getElementById('m1-cand-stats').innerHTML = `
    <div><span>Valid test-scene cells</span><strong>${(cs.valid_pixels || 0).toLocaleString()} (128 m)</strong></div>
    <div><span>Mean stored score</span><strong>${cs.mean_score_pct}% (vs ${cs.true_proxy_positive_rate_pct}% true proxy rate)</strong></div>
    <div><span>Cells with score &ge; 20%</span><strong>${cs.pct_valid_pixels_score_ge_20?.toFixed(1)}%</strong></div>
    <div><span>Highest-scoring pixel</span><strong style="color:var(--color-gold)">${cs.max_score_pct}% (${hp.distance_to_scene_edge_km?.toFixed(2)} km to edge — possible edge effect)</strong></div>
  `;

  document.getElementById('m1-craters-tbody').innerHTML = (mState.craters.craters || [])
    .map(
      (c) => `
    <tr>
      <td style="font-weight:600">${c.name}</td>
      <td class="num">${c.lat_deg.toFixed(1)}°, ${c.lon_deg.toFixed(1)}° (approx.)</td>
      <td class="num">${c.radius_km.toFixed(1)} km</td>
      <td>${(c.covered_by_verified_scenes || []).length} verified (${(c.covered_by_scenes || []).length} total)</td>
    </tr>
  `
    )
    .join('');

  // Render Shackleton centre + 12 Unordered Candidate Zones with 4m crops
  const cropsByName = {};
  (mState.imagesIndex.crops || []).forEach((c) => {
    cropsByName[c.name] = c;
  });

  const zonesList = mState.reality.zones_v1 || [];
  const cards = [];

  // 1) Shackleton centre reference crop
  const shack = cropsByName['shackleton_centre'];
  if (shack) {
    cards.push(buildCropCardHtml({
      title: 'Shackleton crater floor reference',
      tag: 'No enrichment found',
      tagCls: 'badge-status-muted',
      meta: `Approx Lat: ${shack.lat_deg.toFixed(3)}°, Lon: ${shack.lon_deg.toFixed(3)}° · Pixel pos. rate: ${(shack.pixel_positive_rate * 100).toFixed(1)}% · Valid: ${(shack.valid_fraction * 100).toFixed(1)}%`,
      crop: shack,
    }));
  }

  // 2) 12 Unordered Candidate Zones (plateau 43.2-43.5%)
  zonesList.forEach((z) => {
    const crop = cropsByName[`zone_${z.region}`];
    cards.push(buildCropCardHtml({
      title: `Candidate region ${z.region}`,
      tag: `${z.candidate_score_pct}% plateau score`,
      tagCls: 'badge-status-pass',
      meta: `Area: ${z.area_km2} km² · Near ${z.nearest_known_crater} (${z.dist_to_centre_km} km, ${z.inside_rim ? 'inside rim' : 'exterior'}) · Approx ${z.lat_deg.toFixed(3)}°, ${z.lon_deg.toFixed(3)}°${crop ? ` · Crop valid: ${(crop.valid_fraction * 100).toFixed(1)}%` : ''}`,
      crop,
    }));
  });

  const zonesGrid = document.getElementById('m1-zones-grid');
  zonesGrid.innerHTML = cards.join('');

  // Recolour any PPR crop canvases via luminance -> colourRampRatio (no forbidden magma colormap!)
  zonesGrid.querySelectorAll('canvas[data-ppr-src]').forEach((cvs) => {
    const src = cvs.dataset.pprSrc;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = src;
    img.onload = () => {
      cvs.width = 256;
      cvs.height = 256;
      const ctx = cvs.getContext('2d');
      ctx.drawImage(img, 0, 0, 256, 256);
      const id = ctx.getImageData(0, 0, 256, 256);
      const px = id.data;
      const lut = colourRampRatio._lut;
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] === 0) continue;
        const lum = (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) / 255;
        const li = Math.round(lum * 255) * 4;
        px[i] = lut[li];
        px[i + 1] = lut[li + 1];
        px[i + 2] = lut[li + 2];
      }
      ctx.putImageData(id, 0, 0);
    };
  });

  // Wire Lightbox click for crops
  const modal = document.getElementById('m1-lightbox');
  const modalImg = document.getElementById('m1-lb-img');
  const modalTitle = document.getElementById('m1-lb-title');
  zonesGrid.querySelectorAll('img[data-lb-title]').forEach((imgEl) => {
    imgEl.addEventListener('click', () => {
      modalImg.src = imgEl.src;
      modalTitle.textContent = imgEl.dataset.lbTitle;
      modal.hidden = false;
    });
  });
  document.getElementById('m1-lb-close').addEventListener('click', () => {
    modal.hidden = true;
  });
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.hidden = true;
  });
}

function buildCropCardHtml({ title, tag, tagCls, meta, crop }) {
  const lhUrl = crop?.files?.lh ? assetUrl(crop.files.lh) : '';
  const lvUrl = crop?.files?.lv ? assetUrl(crop.files.lv) : '';
  const lblUrl = crop?.files?.label ? assetUrl(crop.files.label) : '';
  const pprUrl = crop?.files?.ppr ? assetUrl(crop.files.ppr) : '';

  return `
    <article class="zone-card">
      <div>
        <div class="zone-card-head">
          <h4>${title}</h4>
          <span class="badge ${tagCls}">${tag}</span>
        </div>
        <p class="zone-meta">${meta}</p>
        ${
          crop
            ? `<div class="zone-crops">
                <div><span>LH dB</span><img src="${lhUrl}" alt="${title} LH crop" data-lb-title="${title} — LH backscatter (4 m)" loading="lazy"></div>
                <div><span>LV dB</span><img src="${lvUrl}" alt="${title} LV crop" data-lb-title="${title} — LV backscatter (4 m)" loading="lazy"></div>
                <div><span>PPR (recoloured)</span><canvas data-ppr-src="${pprUrl}" title="${title} — PPR recoloured in navy-gold ramp"></canvas></div>
                <div><span>Proxy label</span><img src="${lblUrl}" alt="${title} label crop" data-lb-title="${title} — Proxy positive mask (4 m)" loading="lazy"></div>
              </div>`
            : ''
        }
      </div>
      <a class="btn btn-sm" href="preprocessing.html#scenes&amp;scene=${TEST_SCENE_ID}&amp;layer=score" style="width:100%">Inspect 2025-10-03 score in Scenes &rarr;</a>
    </article>
  `;
}

// ---------------------------------------------------------------------------
// 5. Limitations & Downloads
// ---------------------------------------------------------------------------

async function renderLimitationsAndDownloads() {
  try {
    const [limitsMd, methodsMd, linksData, assetGuide] = await Promise.all([
      fetchText('content/limitations.md'),
      fetchText('content/model_methods.md'),
      fetchJson('content/links.json'),
      fetchText('ASSET_GUIDE.md'),
    ]);

    document.getElementById('m1-limits-md').innerHTML = renderMarkdown(limitsMd);
    document.getElementById('m1-methods-md').innerHTML = renderMarkdown(methodsMd);
    document.getElementById('m1-asset-guide').textContent = assetGuide;

    const localFiles = [
      { name: 'gbm-pixel_model.json', size: '909 KB', desc: 'Final pixel-level LightGBM model parameters & trees' },
      { name: 'gbm-region_model.json', size: '937 KB', desc: 'Region-level LightGBM comparison model' },
      { name: 'ch2_sar_ncxl_20251003t123305739_gbm-pixel_candidate_map.tif', size: '25.9 MB', desc: 'Candidate map GeoTIFF for test scene 2025-10-03' },
      { name: 'blind-region_best.pt', size: '8.3 MB', desc: 'Blind-region PyTorch U-Net checkpoint (collapsed baseline)' },
      { name: 'emulate-pixel_best.pt', size: '8.3 MB', desc: 'Pixel emulation PyTorch U-Net checkpoint (sanity check)' },
      { name: 'isro-preprocessing.ipynb', size: '315 KB', desc: 'DFSAR preprocessing & patch extraction notebook' },
      { name: 'isro-1.ipynb', size: '85 KB', desc: 'Model 1 training & evaluation notebook' },
      { name: 'isro-2.ipynb', size: '293 KB', desc: 'Reality checks & integrity validation notebook' },
    ];

    document.getElementById('m1-downloads-tbody').innerHTML = localFiles
      .map(
        (f) => `
      <tr>
        <td class="mono">${f.name}</td>
        <td>${f.desc}</td>
        <td class="num">${f.size}</td>
        <td><a class="btn btn-sm" href="${rootUrl('downloads/' + f.name)}" download="${f.name}">Download</a></td>
      </tr>
    `
      )
      .join('');

    const kg = linksData.kaggle || {};
    const kaggleRows = [
      ['Model 1 output dataset', kg.model_output_dataset],
      ['Preprocessed DFSAR dataset', kg.preprocessed_dataset],
      ['Preprocessing notebook (isro-preprocessing)', kg.preprocessing_notebook],
      ['Model 1 notebook (isro-1)', kg.model_notebook],
      ['Integrity notebook (isro-2)', kg.integrity_notebook],
    ];
    document.getElementById('m1-kaggle-links').innerHTML = kaggleRows
      .filter(([, u]) => Boolean(u))
      .map(
        ([lbl, u]) => `
        <a class="btn btn-sm" href="${u}" target="_blank" rel="noopener noreferrer">${lbl} &rarr;</a>
      `
      )
      .join('');
  } catch (err) {
    showPageError('panel-downloads', 'Could not load download references', err, assetUrl('content/links.json'));
  }

  document.getElementById('m1-csv-export').addEventListener('click', () => {
    const zones = mState.reality.zones_v1 || [];
    let csv = 'region_id,area_km2,candidate_score_pct,candidate_score_max_pct,approx_lat_deg,approx_lon_deg,nearest_known_crater,dist_to_centre_km,inside_rim,evidence_level,is_probability_of_ice\n';
    zones.forEach((z) => {
      csv += `${z.region},${z.area_km2},${z.candidate_score_pct},${z.candidate_score_max_pct},${z.lat_deg},${z.lon_deg},"${z.nearest_known_crater}",${z.dist_to_centre_km},${z.inside_rim},"${z.evidence_level}",${z.is_probability_of_ice}\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'model1_candidate_zones_plateau.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });
}

// ---------------------------------------------------------------------------
// Section Highlight on Scroll / Hash Deep-link
// ---------------------------------------------------------------------------

function setupStickySectionNav() {
  const navLinks = Array.from(document.querySelectorAll('.m1-side-link'));
  const sections = navLinks
    .map((a) => document.querySelector(a.getAttribute('href')))
    .filter(Boolean);

  const highlight = (id) => {
    navLinks.forEach((a) => a.classList.toggle('is-active', a.getAttribute('href') === `#${id}`));
  };

  if (window.location.hash) {
    const target = document.querySelector(window.location.hash);
    if (target) {
      setTimeout(() => target.scrollIntoView({ behavior: 'auto', block: 'start' }), 60);
      highlight(target.id);
    }
  }

  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          highlight(e.target.id);
          break;
        }
      }
    },
    { rootMargin: '-20% 0px -65% 0px' }
  );
  sections.forEach((s) => io.observe(s));
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

async function boot() {
  await initPage({ page: 'model1' });
  setupStickySectionNav();

  const stageEl = document.getElementById('m1-stage');
  try {
    const [
      expOverview,
      metrics,
      trainingHist,
      expMeta,
      calib,
      reality,
      candSummary,
      craters,
      persistence,
      selftests,
      config,
      labelSettings,
      fixes,
      imagesIndex,
    ] = await Promise.all([
      fetchJson('model/experiments_overview.json'),
      fetchJson('model/metrics.json'),
      fetchJson('model/training_history.json'),
      fetchJson('model/experiment_meta.json'),
      fetchJson('model/calibration.json'),
      fetchJson('model/reality_checks.json'),
      fetchJson('model/candidate_map_summary.json'),
      fetchJson('model/craters.json'),
      fetchJson('model/persistence.json'),
      fetchJson('model/selftests.json'),
      fetchJson('model/config.json'),
      fetchJson('model/label_settings.json'),
      fetchJson('model/model_fixes_timeline.json'),
      fetchJson('images/images_index.json'),
    ]);

    mState.expOverview = expOverview;
    mState.metrics = metrics;
    mState.trainingHist = trainingHist;
    mState.expMeta = expMeta;
    mState.calib = calib;
    mState.reality = reality;
    mState.candSummary = candSummary;
    mState.craters = craters;
    mState.persistence = persistence;
    mState.selftests = selftests;
    mState.config = config;
    mState.labelSettings = labelSettings;
    mState.fixes = fixes;
    mState.imagesIndex = imagesIndex;

    renderSummary();
    renderExperiments();
    renderResultsExtra();
    renderRealityChecks();
    renderCandidateSummaryAndCraters();
    initCandidateMapPreview();
    renderLimitationsAndDownloads();
  } catch (err) {
    showPageError(stageEl, 'Failed to load Model 1 datasets', err, assetUrl('model/metrics.json'));
  }
}

boot();
