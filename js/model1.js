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
  computeValidBounds,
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
  activeCalibExp: 'gbm-pixel',
  activeFigView: 'all',
  mapLayer: 'score',
  mapThresholdPct: 0,
  mapManifest: null,
  scoreGrid: null,
  rciGrid: null,
  mapValidBounds: null,
  mapView: { scale: 1, tx: 0, ty: 0 },
  mapDrag: { active: false, startX: 0, startY: 0, origTx: 0, origTy: 0 },
  mapOffscreen: document.createElement('canvas'),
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

function openLightbox({ src, title, sub = '', caption = '', pixelated = false }) {
  const modal = document.getElementById('m1-lightbox');
  const modalImg = document.getElementById('m1-lb-img');
  const modalTitle = document.getElementById('m1-lb-title');
  const modalSub = document.getElementById('m1-lb-sub');
  const modalCaption = document.getElementById('m1-lb-caption');
  const zoomBtn = document.getElementById('m1-lb-zoom');
  if (!modal || !modalImg) return;

  modalImg.classList.remove('is-zoomed');
  modalImg.style.imageRendering = pixelated ? 'pixelated' : 'auto';
  modalImg.src = src;
  modalTitle.textContent = title;
  if (modalSub) modalSub.textContent = sub;
  if (modalCaption) modalCaption.textContent = caption;
  if (zoomBtn) zoomBtn.textContent = 'Zoom 1.8×';
  modal.hidden = false;
}

function wireLightboxControls() {
  const modal = document.getElementById('m1-lightbox');
  const modalImg = document.getElementById('m1-lb-img');
  const zoomBtn = document.getElementById('m1-lb-zoom');
  const closeBtn = document.getElementById('m1-lb-close');
  if (!modal || !modalImg) return;

  const toggleZoom = () => {
    const z = modalImg.classList.toggle('is-zoomed');
    if (zoomBtn) zoomBtn.textContent = z ? 'Reset fit' : 'Zoom 1.8×';
  };
  if (zoomBtn) zoomBtn.addEventListener('click', toggleZoom);
  modalImg.addEventListener('click', toggleZoom);
  if (closeBtn) closeBtn.addEventListener('click', () => { modal.hidden = true; });
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.hidden = true;
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.hidden) modal.hidden = true;
  });
}

function drawApComparisonChart() {
  const cvs = document.getElementById('m1-cvs-apcompare');
  if (!cvs || !mState.metrics.length) return;
  const exps = ['emulate-pixel', 'gbm-pixel', 'blind-region', 'gbm-region'];
  const rows = exps.map((id) => {
    const m = mState.metrics.find((r) => r.experiment === id && r.subset === 'all') || {};
    const v = mState.config?.validation?.[id]?.ap ?? 0;
    return {
      id,
      testAp: m.AP ?? 0,
      baseAp: m.per_pixel_baseline_AP ?? 0,
      valAp: v,
      prev: m.positive_rate ?? 0,
    };
  });

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = cvs.clientWidth || 460;
  const cssH = 240;
  cvs.width = cssW * dpr;
  cvs.height = cssH * dpr;
  const ctx = cvs.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#0c1422';
  ctx.fillRect(0, 0, cssW, cssH);

  const pad = { top: 18, right: 16, bottom: 42, left: 48 };
  const pW = cssW - pad.left - pad.right;
  const pH = cssH - pad.top - pad.bottom;

  ctx.strokeStyle = 'rgba(85,103,125,0.3)';
  ctx.fillStyle = '#b9bec4';
  ctx.font = '11px Inter, sans-serif';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const val = (4 - i) * 0.25;
    const y = pad.top + (pH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + pW, y);
    ctx.stroke();
    ctx.fillText(val.toFixed(2), pad.left - 6, y + 4);
  }

  const groupW = pW / rows.length;
  const barW = Math.min(18, (groupW - 22) / 3);
  rows.forEach((r, idx) => {
    const gx = pad.left + idx * groupW + (groupW - barW * 3 - 6) / 2;
    const drawBar = (bx, val, color) => {
      const h = val * pH;
      ctx.fillStyle = color;
      ctx.fillRect(bx, pad.top + pH - h, barW, Math.max(2, h));
    };
    drawBar(gx, r.testAp, '#b79c62');
    drawBar(gx + barW + 3, r.baseAp, '#d3dfe3');
    drawBar(gx + (barW + 3) * 2, r.valAp, '#8d98a5');

    ctx.fillStyle = r.id === 'gbm-pixel' ? '#b79c62' : '#ece8de';
    ctx.textAlign = 'center';
    ctx.fillText(r.id, pad.left + (idx + 0.5) * groupW, pad.top + pH + 16);
  });

  ctx.fillStyle = '#8d98a5';
  ctx.textAlign = 'center';
  ctx.fillText('Experiment (AP 0.0 – 1.0)', pad.left + pW / 2, cssH - 6);

  const tip = getChartTooltip();
  cvs.addEventListener('mousemove', (e) => {
    const rect = cvs.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const idx = Math.floor((mx - pad.left) / groupW);
    if (idx < 0 || idx >= rows.length) {
      tip.hidden = true;
      return;
    }
    const r = rows[idx];
    positionTooltip(
      tip,
      e.clientX,
      e.clientY,
      `<div class="tooltip-title">${r.id}</div>
       <div class="tooltip-row"><span class="tooltip-key">Test AP (2025-10-03)</span><span class="tooltip-val">${r.testAp.toFixed(4)}</span></div>
       <div class="tooltip-row"><span class="tooltip-key">Per-pixel baseline AP</span><span class="tooltip-val">${r.baseAp.toFixed(4)}</span></div>
       <div class="tooltip-row"><span class="tooltip-key">Val AP (2025-10-16)</span><span class="tooltip-val">${r.valAp.toFixed(4)}</span></div>
       <div class="tooltip-row"><span class="tooltip-key">Test prevalence (random AP)</span><span class="tooltip-val">${(r.prev * 100).toFixed(2)}%</span></div>`
    );
  });
  cvs.addEventListener('mouseleave', () => { tip.hidden = true; });
}

function drawCalibrationChart(expId = mState.activeCalibExp || 'gbm-pixel') {
  const cvs = document.getElementById('m1-cvs-calib');
  const titleEl = document.getElementById('m1-calib-title');
  const capEl = document.getElementById('m1-calib-caption');
  const entry = mState.calib?.[expId];
  const lut = entry?.lut;
  if (!cvs || !Array.isArray(lut) || lut.length === 0) return;

  const lutMin = Math.min(...lut);
  const lutMax = Math.max(...lut);
  const metricRow = mState.metrics.find((r) => r.experiment === expId && r.subset === 'all');
  if (titleEl) titleEl.textContent = `${expId} empirical validation LUT`;
  if (capEl) {
    const eceStr = metricRow && metricRow.ECE !== null ? metricRow.ECE.toFixed(4) : '—';
    const extra = expId === 'gbm-pixel'
      ? ' Because this LUT was fitted on the higher-prevalence validation scene (36.0%), 2025-10-03 test scores average 34.9% vs 18.3% true proxy prevalence (lowest score floor 6.4%, peak 97.2% / 96.85% in GeoTIFF).'
      : expId === 'emulate-pixel'
      ? ' Sanity check only: the emulator sees the exact log-PPR decision margin, producing an almost flat near-diagonal LUT across 0.00–1.00.'
      : expId === 'blind-region'
      ? ` Collapsed model LUT remains elevated (${(lutMin * 100).toFixed(1)}%–${(lutMax * 100).toFixed(1)}%), causing almost every pixel to exceed the operating threshold.`
      : ` Random-level region model LUT compressed above ${(lutMin * 100).toFixed(1)}% (Test ECE ${eceStr}).`;
    capEl.textContent = `LUT range: ${(lutMin * 100).toFixed(2)}% – ${(lutMax * 100).toFixed(2)}% · Operating thr: ${entry.operating_threshold?.toFixed(4) ?? '—'} · Test ECE: ${eceStr}.${extra}`;
  }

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
  cvs.onmousemove = (e) => {
    const rect = cvs.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const t = Math.max(0, Math.min(1, (mx - pad.left) / pW));
    const idx = Math.round(t * (lut.length - 1));
    positionTooltip(
      tip,
      e.clientX,
      e.clientY,
      `<div class="tooltip-title">${expId} calibration lookup</div>
       <div class="tooltip-row"><span class="tooltip-key">Model raw score bin</span><span class="tooltip-val">${t.toFixed(3)}</span></div>
       <div class="tooltip-row"><span class="tooltip-key">Mapped LUT score</span><span class="tooltip-val">${(lut[idx] * 100).toFixed(2)}%</span></div>`
    );
  };
  cvs.onmouseleave = () => {
    tip.hidden = true;
  };
}

function renderResultsExtra() {
  drawApComparisonChart();
  drawInteractiveHistoryChart('m1-cvs-emulate', mState.trainingHist['emulate-pixel'], 'emulate-pixel');
  drawInteractiveHistoryChart('m1-cvs-blind', mState.trainingHist['blind-region'], 'blind-region');
  drawFeatureImportanceChart();
  drawCalibrationChart(mState.activeCalibExp);

  const calibSel = document.getElementById('m1-calib-select');
  if (calibSel) {
    calibSel.value = mState.activeCalibExp;
    calibSel.addEventListener('change', () => {
      mState.activeCalibExp = calibSel.value;
      drawCalibrationChart(mState.activeCalibExp);
    });
  }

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

  drawLosoChart(rc.loso || []);
  drawCraterChart(rc.crater || []);
}

function drawLosoChart(losoRows) {
  const cvs = document.getElementById('m1-cvs-loso');
  if (!cvs || !losoRows.length) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = cvs.clientWidth || 440;
  const cssH = 230;
  cvs.width = cssW * dpr;
  cvs.height = cssH * dpr;
  const ctx = cvs.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#0c1422';
  ctx.fillRect(0, 0, cssW, cssH);

  const pad = { top: 16, right: 14, bottom: 40, left: 44 };
  const pW = cssW - pad.left - pad.right;
  const pH = cssH - pad.top - pad.bottom;

  ctx.strokeStyle = 'rgba(85,103,125,0.3)';
  ctx.fillStyle = '#b9bec4';
  ctx.font = '11px Inter, sans-serif';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const v = ((4 - i) * 0.8) / 4;
    const y = pad.top + (pH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + pW, y);
    ctx.stroke();
    ctx.fillText(v.toFixed(2), pad.left - 5, y + 4);
  }

  const gw = pW / losoRows.length;
  const bw = Math.min(14, (gw - 16) / 3);
  losoRows.forEach((r, idx) => {
    const gx = pad.left + idx * gw + (gw - bw * 3 - 4) / 2;
    const drawB = (bx, val, col) => {
      const h = (val / 0.8) * pH;
      ctx.fillStyle = col;
      ctx.fillRect(bx, pad.top + pH - h, bw, Math.max(2, h));
    };
    drawB(gx, r.AP_all, '#b79c62');
    drawB(gx + bw + 2, r.AP_no_incidence, '#d3dfe3');
    drawB(gx + (bw + 2) * 2, r.prevalence, '#8d98a5');
    ctx.fillStyle = '#ece8de';
    ctx.textAlign = 'center';
    ctx.fillText(r.held_out.slice(4, 8) + ' ' + r.held_out.slice(9, 13), pad.left + (idx + 0.5) * gw, pad.top + pH + 15);
  });
  ctx.fillStyle = '#8d98a5';
  ctx.textAlign = 'center';
  ctx.fillText('Held-out L-band scene (AP)', pad.left + pW / 2, cssH - 6);

  const tip = getChartTooltip();
  cvs.onmousemove = (e) => {
    const rect = cvs.getBoundingClientRect();
    const idx = Math.floor((e.clientX - rect.left - pad.left) / gw);
    if (idx < 0 || idx >= losoRows.length) { tip.hidden = true; return; }
    const r = losoRows[idx];
    positionTooltip(tip, e.clientX, e.clientY,
      `<div class="tooltip-title">LOSO: ${r.held_out}</div>
       <div class="tooltip-row"><span class="tooltip-key">AP (all 13 features)</span><span class="tooltip-val">${r.AP_all.toFixed(3)} (${r.lift_all.toFixed(2)}×)</span></div>
       <div class="tooltip-row"><span class="tooltip-key">AP (no incidence)</span><span class="tooltip-val">${r.AP_no_incidence.toFixed(3)} (${r.lift_no_incidence.toFixed(2)}×)</span></div>
       <div class="tooltip-row"><span class="tooltip-key">Prevalence baseline</span><span class="tooltip-val">${(r.prevalence * 100).toFixed(1)}%</span></div>`
    );
  };
  cvs.onmouseleave = () => { tip.hidden = true; };
}

function drawCraterChart(craterRows) {
  const cvs = document.getElementById('m1-cvs-crater');
  if (!cvs || !craterRows.length) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = cvs.clientWidth || 440;
  const cssH = 230;
  cvs.width = cssW * dpr;
  cvs.height = cssH * dpr;
  const ctx = cvs.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#0c1422';
  ctx.fillRect(0, 0, cssW, cssH);

  const pad = { top: 16, right: 14, bottom: 40, left: 46 };
  const pW = cssW - pad.left - pad.right;
  const pH = cssH - pad.top - pad.bottom;

  ctx.strokeStyle = 'rgba(85,103,125,0.3)';
  ctx.fillStyle = '#b9bec4';
  ctx.font = '11px Inter, sans-serif';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const pct = (4 - i) * 10;
    const y = pad.top + (pH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + pW, y);
    ctx.stroke();
    ctx.fillText(pct + '%', pad.left - 5, y + 4);
  }

  const gw = pW / craterRows.length;
  const bw = Math.min(20, (gw - 18) / 2);
  craterRows.forEach((r, idx) => {
    const gx = pad.left + idx * gw + (gw - bw * 2 - 4) / 2;
    const hFloor = Math.min(1, r.pos_rate_floor / 0.4) * pH;
    const hSurr = Math.min(1, r.pos_rate_surroundings / 0.4) * pH;
    ctx.fillStyle = '#b79c62';
    ctx.fillRect(gx, pad.top + pH - hFloor, bw, Math.max(2, hFloor));
    ctx.fillStyle = '#d3dfe3';
    ctx.fillRect(gx + bw + 4, pad.top + pH - hSurr, bw, Math.max(2, hSurr));
    ctx.fillStyle = '#ece8de';
    ctx.textAlign = 'center';
    ctx.fillText(r.scene.slice(0, 8), pad.left + (idx + 0.5) * gw, pad.top + pH + 15);
  });
  ctx.fillStyle = '#8d98a5';
  ctx.textAlign = 'center';
  ctx.fillText('Verified scene (Shackleton floor vs surroundings rate)', pad.left + pW / 2, cssH - 6);

  const tip = getChartTooltip();
  cvs.onmousemove = (e) => {
    const rect = cvs.getBoundingClientRect();
    const idx = Math.floor((e.clientX - rect.left - pad.left) / gw);
    if (idx < 0 || idx >= craterRows.length) { tip.hidden = true; return; }
    const r = craterRows[idx];
    positionTooltip(tip, e.clientX, e.clientY,
      `<div class="tooltip-title">Shackleton · ${r.scene}</div>
       <div class="tooltip-row"><span class="tooltip-key">Floor pos. rate</span><span class="tooltip-val">${(r.pos_rate_floor * 100).toFixed(1)}%</span></div>
       <div class="tooltip-row"><span class="tooltip-key">Surroundings rate</span><span class="tooltip-val">${(r.pos_rate_surroundings * 100).toFixed(1)}%</span></div>
       <div class="tooltip-row"><span class="tooltip-key">Enrichment ratio</span><span class="tooltip-val">${r.ratio.toFixed(2)}× [${r.ci_lo.toFixed(2)}–${r.ci_hi.toFixed(2)}]</span></div>`
    );
  };
  cvs.onmouseleave = () => { tip.hidden = true; };
}

// ---------------------------------------------------------------------------
// 4. Three Supplied Model 1 GeoTIFF Scientific Figures
// ---------------------------------------------------------------------------

const MODEL1_TIFF_FIGURES = [
  {
    id: 'overview',
    file: 'images/model1/1_candidate_score_overview.webp',
    title: 'Figure 1 — Candidate score map overview (2025-10-03)',
    sub: '4 m/px · Polar stereographic km · ~121 km × 10 km swath · Stretch 20–215 (raw 0–254)',
    caption: 'Spatial overview of the Model 1 (gbm-pixel) candidate-score GeoTIFF for south polar swath 2025-10-03 12:33 UTC (~121 km long, ~10 km wide) in lunar south-polar stereographic coordinates, with 20 km scale bar, grid-north arrow, and display stretch 20–215 over stored scores 0–254. Dark interior cutouts indicate NoData gaps/radar shadows (255). Broad medium-to-high score shading reflects the 34.91% mean / 69.61% >= 20% plateau — proxy-label candidate score, not confirmed ice.',
  },
  {
    id: 'unrolled',
    file: 'images/model1/2_swath_unrolled.webp',
    title: 'Figure 2 — Swath unrolled along track (0–121 km)',
    sub: '8 m/px display · 3 consecutive strips (0–40, 40–81, 81–121 km) · Stretch 20–215',
    caption: 'The same 2025-10-03 candidate-score swath rotated so track direction runs left to right across three consecutive segments (0–40 km, 40–81 km, 81–121 km) at 8 m/px display resolution with identical 20–215 colour stretch. Enables inspection of along-track continuity, edge effects near swath borders, and unobserved NoData dropouts across all 121 km. Proxy-label candidate score — not confirmed ice.',
  },
  {
    id: 'hotspot',
    file: 'images/model1/3_hotspot_detail.webp',
    title: 'Figure 3 — Highest-density candidate zone (6 × 6 km crop)',
    sub: '4 m/px native crop · 3 panels: Candidate score | Smoothed ~24 m display aid | Score distribution',
    caption: 'Detailed 6 × 6 km crop at 4 m/px around the highest-density candidate area (-29.5 to -23.5 km X, 22.8 to 28.8 km Y). Left: native 4 m candidate score. Middle: ~24 m smoothed display stretch — a visualization aid only, NOT a new model output or higher-resolution measurement — overlaid with white "DOP-compatible zone edge" contours. Verification from isro-1.ipynb Cell 10: this GeoTIFF Band 2 flag encodes |NPD| < 0.13 (an amplitude-only NPD compatibility proxy, NOT measured Stokes DOP), and in the 2025-10-03 test scene PPR > 1.589 mathematically forces |NPD| > 0.227 (0.0% of proxy-positives satisfy it). Right: score distributions split by that flag. Proxy-label candidate score — not confirmed ice.',
  },
];

function renderTiffFigures() {
  const grid = document.getElementById('m1-fig-grid');
  if (!grid) return;

  const paintFigures = () => {
    const view = mState.activeFigView;
    const isAll = view === 'all';
    grid.classList.toggle('is-all', isAll);
    const items = isAll ? MODEL1_TIFF_FIGURES : MODEL1_TIFF_FIGURES.filter((f) => f.id === view);

    grid.innerHTML = items.map((fig) => `
      <figure class="m1-fig-card" style="margin:0">
        <div>
          <strong style="color:var(--color-moon);font-size:1.0625rem;display:block">${fig.title}</strong>
          <div class="m1-fig-meta"><span>${fig.sub}</span></div>
        </div>
        <div class="m1-fig-frame">
          <img src="${assetUrl(fig.file)}" alt="${fig.title} — Proxy-label candidate score, not confirmed ice" data-fig-id="${fig.id}" loading="lazy">
        </div>
        <figcaption style="color:var(--color-silver);font-size:0.875rem;line-height:1.55">
          ${fig.caption}
        </figcaption>
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem">
          <span style="color:var(--color-gold);font-size:0.8125rem;font-weight:600">Proxy-label candidate score — not confirmed ice.</span>
          <button type="button" class="btn btn-sm m1-fig-zoom-btn" data-fig-id="${fig.id}">Inspect full size &rarr;</button>
        </div>
      </figure>
    `).join('');

    grid.querySelectorAll('img[data-fig-id], .m1-fig-zoom-btn').forEach((el) => {
      el.addEventListener('click', () => {
        const fig = MODEL1_TIFF_FIGURES.find((f) => f.id === el.dataset.figId);
        if (!fig) return;
        openLightbox({
          src: assetUrl(fig.file),
          title: fig.title,
          sub: `${fig.sub} · Proxy-label candidate score — not confirmed ice`,
          caption: fig.caption,
          pixelated: false,
        });
      });
    });
  };

  document.querySelectorAll('.m1-fig-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      mState.activeFigView = btn.dataset.fig;
      document.querySelectorAll('.m1-fig-tab').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
      });
      paintFigures();
    });
  });

  paintFigures();
}

// ---------------------------------------------------------------------------
// 5. Interactive Candidate Map (128 m binary grid + score distribution), Craters & Zones
// ---------------------------------------------------------------------------

function paintMapOffscreen() {
  if (!mState.mapManifest || !mState.scoreGrid || !mState.rciGrid) return;
  const W = mState.mapManifest.grid_w;
  const H = mState.mapManifest.grid_h;
  const off = mState.mapOffscreen;
  off.width = W;
  off.height = H;
  const ctx = off.getContext('2d');
  const img = ctx.createImageData(W, H);
  const data = mState.mapLayer === 'score' ? mState.scoreGrid : mState.rciGrid;
  const vmin = mState.mapLayer === 'score' ? 20 : 0;
  const vmax = mState.mapLayer === 'score' ? 140 : 100;
  const span = vmax - vmin;
  const lut = colourRampRatio._lut;
  const thrPct = mState.mapThresholdPct || 0;
  const thrRaw = (thrPct / 100) * 254;

  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    const p = i * 4;
    if (!Number.isFinite(v)) {
      img.data[p + 3] = 0;
      continue;
    }
    const sc = mState.scoreGrid[i];
    if (thrPct > 0 && Number.isFinite(sc) && sc >= thrRaw) {
      // Gold highlight for cells exceeding demo threshold
      img.data[p] = 212;
      img.data[p + 1] = 180;
      img.data[p + 2] = 98;
      img.data[p + 3] = 255;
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
}

function fitCandidateMapView() {
  const cvs = document.getElementById('m1-map-canvas');
  const stage = document.getElementById('m1-map-stage');
  if (!cvs || !stage || !mState.mapManifest) return;
  const vw = stage.clientWidth || 640;
  const vh = stage.clientHeight || 460;
  if (cvs.width !== vw || cvs.height !== vh) {
    cvs.width = vw;
    cvs.height = vh;
  }
  const b = mState.mapValidBounds || {
    minCol: 0,
    minRow: 0,
    boxWidth: mState.mapManifest.grid_w,
    boxHeight: mState.mapManifest.grid_h,
  };
  const scale = Math.min((vw * 0.92) / b.boxWidth, (vh * 0.92) / b.boxHeight);
  const cx = b.minCol + b.boxWidth / 2;
  const cy = b.minRow + b.boxHeight / 2;
  mState.mapView.scale = scale;
  mState.mapView.tx = vw / 2 - cx * scale;
  mState.mapView.ty = vh / 2 - cy * scale;
}

function redrawCandidateMap() {
  const cvs = document.getElementById('m1-map-canvas');
  const stage = document.getElementById('m1-map-stage');
  if (!cvs || !stage || !mState.mapManifest) return;
  const vw = stage.clientWidth || 640;
  const vh = stage.clientHeight || 460;
  if (cvs.width !== vw || cvs.height !== vh) {
    cvs.width = vw;
    cvs.height = vh;
  }
  const ctx = cvs.getContext('2d');
  ctx.fillStyle = '#0c1422';
  ctx.fillRect(0, 0, vw, vh);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(mState.mapView.tx, mState.mapView.ty);
  ctx.scale(mState.mapView.scale, mState.mapView.scale);
  ctx.drawImage(mState.mapOffscreen, 0, 0);
  ctx.restore();

  // Update scale bar
  const barEl = document.getElementById('m1-map-scale-bar');
  const lblEl = document.getElementById('m1-map-scale-label');
  if (barEl && lblEl) {
    const cellM = mState.mapManifest.cell_m || 128;
    const pxPerM = mState.mapView.scale / cellM;
    const rawM = 90 / Math.max(pxPerM, 1e-6);
    const opts = [1, 2, 5, 10, 20, 25, 50];
    let bestKm = 20;
    for (const k of opts) {
      if (k * 1000 >= rawM * 0.6) { bestKm = k; break; }
    }
    barEl.style.width = `${Math.max(24, Math.min(180, Math.round(bestKm * 1000 * pxPerM)))}px`;
    lblEl.textContent = `${bestKm} km`;
  }
}

function drawScoreDistributionChart() {
  const cvs = document.getElementById('m1-cvs-scoredist');
  const noteEl = document.getElementById('m1-scoredist-note');
  if (!cvs || !mState.scoreGrid) return;

  const valid = [];
  for (let i = 0; i < mState.scoreGrid.length; i++) {
    if (Number.isFinite(mState.scoreGrid[i])) valid.push(mState.scoreGrid[i]);
  }
  if (!valid.length) return;

  // 25 bins from 0..255 (~0..100%)
  const bins = 25;
  const counts = new Array(bins).fill(0);
  let sum = 0;
  let ge20Count = 0;
  let minV = 255;
  let maxV = 0;
  for (const v of valid) {
    sum += v;
    if (v >= 51) ge20Count++;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
    const b = Math.min(bins - 1, Math.floor((v / 254) * bins));
    counts[b]++;
  }
  const meanPct = (sum / valid.length / 254) * 100;
  const ge20Pct128 = (ge20Count / valid.length) * 100;

  if (noteEl) {
    noteEl.textContent = `128 m cell-averaged distribution (n = ${valid.length.toLocaleString()} valid cells): min ${Math.round(minV)} (${(minV / 254 * 100).toFixed(1)}%), mean ${(sum / valid.length).toFixed(1)} (${meanPct.toFixed(2)}%), max ${Math.round(maxV)} (${(maxV / 254 * 100).toFixed(1)}%). Block-averaging compresses extremes so ${ge20Pct128.toFixed(1)}% of 128 m cells exceed 20%, vs 69.61% at native 4 m TIFF resolution (max 96.85%).`;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = cvs.clientWidth || 560;
  const cssH = 220;
  cvs.width = cssW * dpr;
  cvs.height = cssH * dpr;
  const ctx = cvs.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#0c1422';
  ctx.fillRect(0, 0, cssW, cssH);

  const pad = { top: 16, right: 20, bottom: 38, left: 52 };
  const pW = cssW - pad.left - pad.right;
  const pH = cssH - pad.top - pad.bottom;
  const maxC = Math.max(...counts, 1);

  ctx.strokeStyle = 'rgba(85,103,125,0.3)';
  ctx.fillStyle = '#b9bec4';
  ctx.font = '11px Inter, sans-serif';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const val = Math.round((maxC * (4 - i)) / 4);
    const y = pad.top + (pH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + pW, y);
    ctx.stroke();
    ctx.fillText(val.toLocaleString(), pad.left - 6, y + 4);
  }

  const bw = pW / bins;
  counts.forEach((c, b) => {
    const pctStart = (b / bins) * 100;
    const h = (c / maxC) * (pH - 2);
    ctx.fillStyle = pctStart >= 20 ? 'rgba(183, 156, 98, 0.85)' : 'rgba(85, 103, 125, 0.65)';
    ctx.fillRect(pad.left + b * bw + 1, pad.top + pH - h, Math.max(bw - 2, 1), h);
  });

  // 20% threshold vertical line
  const x20 = pad.left + 0.2 * pW;
  ctx.strokeStyle = '#b79c62';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(x20, pad.top);
  ctx.lineTo(x20, pad.top + pH);
  ctx.stroke();
  ctx.setLineDash([]);

  // Mean line
  const xMean = pad.left + (meanPct / 100) * pW;
  ctx.strokeStyle = '#d3dfe3';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(xMean, pad.top);
  ctx.lineTo(xMean, pad.top + pH);
  ctx.stroke();

  ctx.fillStyle = '#b9bec4';
  ctx.textAlign = 'center';
  for (let p = 0; p <= 100; p += 20) {
    ctx.fillText(`${p}%`, pad.left + (p / 100) * pW, pad.top + pH + 15);
  }
  ctx.fillStyle = '#8d98a5';
  ctx.fillText('Candidate score (% of 254 scale) — Proxy-label candidate score, not confirmed ice', pad.left + pW / 2, cssH - 6);

  const tip = getChartTooltip();
  cvs.onmousemove = (e) => {
    const rect = cvs.getBoundingClientRect();
    const b = Math.floor(((e.clientX - rect.left - pad.left) / pW) * bins);
    if (b < 0 || b >= bins) { tip.hidden = true; return; }
    const lo = Math.round((b / bins) * 100);
    const hi = Math.round(((b + 1) / bins) * 100);
    positionTooltip(tip, e.clientX, e.clientY,
      `<div class="tooltip-title">Score bin ${lo}%–${hi}% (raw ${Math.round(lo * 2.54)}–${Math.round(hi * 2.54)})</div>
       <div class="tooltip-row"><span class="tooltip-key">128 m cells</span><span class="tooltip-val">${counts[b].toLocaleString()}</span></div>
       <div class="tooltip-row"><span class="tooltip-key">Share of valid</span><span class="tooltip-val">${((counts[b] / valid.length) * 100).toFixed(2)}%</span></div>`
    );
  };
  cvs.onmouseleave = () => { tip.hidden = true; };
}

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
    mState.mapValidBounds = computeValidBounds(scoreGrid, mState.mapManifest.grid_w, mState.mapManifest.grid_h);

    paintMapOffscreen();
    fitCandidateMapView();
    redrawCandidateMap();
    drawScoreDistributionChart();
    loading.hidden = true;

    document.querySelectorAll('.m1-map-layer-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.m1-map-layer-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
        mState.mapLayer = btn.dataset.layer;
        paintMapOffscreen();
        redrawCandidateMap();
      });
    });

    const thrSlider = document.getElementById('m1-map-thr');
    const thrVal = document.getElementById('m1-map-thr-val');
    if (thrSlider && thrVal) {
      thrSlider.addEventListener('input', () => {
        mState.mapThresholdPct = parseInt(thrSlider.value, 10) || 0;
        thrVal.textContent = mState.mapThresholdPct > 0 ? `${mState.mapThresholdPct}%` : 'Off';
        paintMapOffscreen();
        redrawCandidateMap();
      });
    }

    const zoomBy = (factor) => {
      const vw = cvs.width || 640;
      const vh = cvs.height || 460;
      const nextScale = Math.max(0.4, Math.min(25, mState.mapView.scale * factor));
      const cx = (vw / 2 - mState.mapView.tx) / mState.mapView.scale;
      const cy = (vh / 2 - mState.mapView.ty) / mState.mapView.scale;
      mState.mapView.scale = nextScale;
      mState.mapView.tx = vw / 2 - cx * nextScale;
      mState.mapView.ty = vh / 2 - cy * nextScale;
      redrawCandidateMap();
    };
    document.getElementById('m1-map-zoom-in')?.addEventListener('click', () => zoomBy(1.35));
    document.getElementById('m1-map-zoom-out')?.addEventListener('click', () => zoomBy(1 / 1.35));
    document.getElementById('m1-map-fit')?.addEventListener('click', () => {
      fitCandidateMapView();
      redrawCandidateMap();
    });

    cvs.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = cvs.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      const nextScale = Math.max(0.4, Math.min(25, mState.mapView.scale * factor));
      const gx = (mx - mState.mapView.tx) / mState.mapView.scale;
      const gy = (my - mState.mapView.ty) / mState.mapView.scale;
      mState.mapView.scale = nextScale;
      mState.mapView.tx = mx - gx * nextScale;
      mState.mapView.ty = my - gy * nextScale;
      redrawCandidateMap();
    }, { passive: false });

    cvs.addEventListener('mousedown', (e) => {
      mState.mapDrag = { active: true, startX: e.clientX, startY: e.clientY, origTx: mState.mapView.tx, origTy: mState.mapView.ty };
    });
    window.addEventListener('mousemove', (e) => {
      if (!mState.mapDrag.active) return;
      mState.mapView.tx = mState.mapDrag.origTx + (e.clientX - mState.mapDrag.startX);
      mState.mapView.ty = mState.mapDrag.origTy + (e.clientY - mState.mapDrag.startY);
      redrawCandidateMap();
    });
    window.addEventListener('mouseup', () => { mState.mapDrag.active = false; });

    const testSceneObj = { id: TEST_SCENE_ID, georef_ok: true };
    cvs.addEventListener('mousemove', (e) => {
      if (mState.mapDrag.active) return;
      const rect = cvs.getBoundingClientRect();
      const col = Math.floor((e.clientX - rect.left - mState.mapView.tx) / mState.mapView.scale);
      const row = Math.floor((e.clientY - rect.top - mState.mapView.ty) / mState.mapView.scale);
      if (col < 0 || col >= mState.mapManifest.grid_w || row < 0 || row >= mState.mapManifest.grid_h) return;
      const idx = row * mState.mapManifest.grid_w + col;
      const { x, y } = cellToMetres(row, col, mState.mapManifest);
      const ll = metresToLatLon(x, y, testSceneObj);
      const sc = mState.scoreGrid[idx];
      const rci = mState.rciGrid[idx];
      document.getElementById('m1-rd-cell').textContent = `${col}, ${row}`;
      document.getElementById('m1-rd-xy').textContent = `${Math.round(x)} m, ${Math.round(y)} m`;
      document.getElementById('m1-rd-latlon').textContent = ll ? `${ll.lat.toFixed(4)}°, ${ll.lon.toFixed(3)}°` : '—';
      document.getElementById('m1-rd-score').textContent = Number.isFinite(sc)
        ? `${sc.toFixed(0)} / 254 (${((sc / 254) * 100).toFixed(1)}%)`
        : 'NoData (255)';
      document.getElementById('m1-rd-rci').textContent = Number.isFinite(rci) ? `${rci.toFixed(0)}%` : 'NoData';
    });

    window.addEventListener('resize', () => {
      fitCandidateMapView();
      redrawCandidateMap();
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

  const renderFilteredZones = () => {
    const filterMode = document.getElementById('m1-zone-filter')?.value || 'all';
    const sortMode = document.getElementById('m1-zone-sort')?.value || 'default';
    const cropsByName = {};
    (mState.imagesIndex.crops || []).forEach((c) => {
      cropsByName[c.name] = c;
    });

    const cards = [];
    const shack = cropsByName['shackleton_centre'];
    if (shack && (filterMode === 'all' || filterMode === 'shackleton' || filterMode === 'inside')) {
      cards.push(buildCropCardHtml({
        title: 'Shackleton crater floor reference',
        tag: 'No enrichment found',
        tagCls: 'badge-status-muted',
        meta: `Approx Lat: ${shack.lat_deg.toFixed(3)}°, Lon: ${shack.lon_deg.toFixed(3)}° · Pixel pos. rate: ${(shack.pixel_positive_rate * 100).toFixed(1)}% · Valid: ${(shack.valid_fraction * 100).toFixed(1)}%`,
        crop: shack,
      }));
    }

    let zonesList = [...(mState.reality.zones_v1 || [])];
    if (filterMode === 'shackleton') zonesList = zonesList.filter((z) => z.nearest_known_crater === 'Shackleton');
    else if (filterMode === 'degerlache') zonesList = zonesList.filter((z) => z.nearest_known_crater === 'de Gerlache');
    else if (filterMode === 'inside') zonesList = zonesList.filter((z) => z.inside_rim);
    else if (filterMode === 'exterior') zonesList = zonesList.filter((z) => !z.inside_rim);

    if (sortMode === 'area_desc') zonesList.sort((a, b) => b.area_km2 - a.area_km2);
    else if (sortMode === 'dist_asc') zonesList.sort((a, b) => a.dist_to_centre_km - b.dist_to_centre_km);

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

    zonesGrid.querySelectorAll('img[data-lb-title]').forEach((imgEl) => {
      imgEl.addEventListener('click', () => {
        openLightbox({
          src: imgEl.src,
          title: imgEl.dataset.lbTitle,
          sub: '4 m/px radar crop · Proxy-label candidate zone — not confirmed ice',
          caption: '512 × 512 px native 4 m crop around candidate zone.',
          pixelated: true,
        });
      });
    });
  };

  document.getElementById('m1-zone-filter')?.addEventListener('change', renderFilteredZones);
  document.getElementById('m1-zone-sort')?.addEventListener('change', renderFilteredZones);
  renderFilteredZones();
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
    wireLightboxControls();
    renderTiffFigures();
    renderCandidateSummaryAndCraters();
    initCandidateMapPreview();
    renderLimitationsAndDownloads();
  } catch (err) {
    showPageError(stageEl, 'Failed to load Model 1 datasets', err, assetUrl('model/metrics.json'));
  }
}

boot();
