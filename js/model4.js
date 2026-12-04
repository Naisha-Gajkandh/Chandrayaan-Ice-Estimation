/**
 * Model 4: Terrain-Aware Lunar Radar Anomaly Attribution (TLRAA)
 * Interactive 11-slide walkthrough, custom themed SVG charts, and slide state.
 */

import { initNav } from './nav.js';
import { MODEL4_DATA } from './model4-data.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const COLORS = {
  bg: '#0E1525',
  surface: '#121B2D',
  border: '#243049',
  grid: '#1E2A42',
  gold: '#C2A25F',
  cream: '#EDE6D3',
  body: '#B8C2D3',
  muted: '#8793A8',
  slateBlue: '#6F8FB8',
  coral: '#D9825B',
  coolBlue: '#5B8DB8',
  neutral: '#5A677D'
};

const state = {
  slideIndex: 0,
  channel: 'both', // 'lh' | 'lv' | 'both'
  notesOpen: false,
  pipeSelected: 1,
  pipeTimer: null,
  calcActual: -10,
  calcPredicted: -13,
  top20Sort: { key: 'rank', dir: 'asc' },
  selectedFile: MODEL4_DATA.outputFiles[6].name,
  highlightedRank: null
};

const els = {};

/* --------------------------------------------------------------------------
   DOM & SVG Helpers
   -------------------------------------------------------------------------- */
function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = String(v);
    else if (k === 'html') node.innerHTML = String(v);
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else {
      node.setAttribute(k, String(v));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === undefined || child === null) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function svg(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = String(text);
  return node;
}

function fmtInt(n) {
  return Number(n).toLocaleString('en-US');
}

/* --------------------------------------------------------------------------
   Floating Tooltip
   -------------------------------------------------------------------------- */
function showTooltip(evt, html) {
  if (!els.tooltip) return;
  els.tooltip.innerHTML = html;
  els.tooltip.hidden = false;
  moveTooltip(evt);
}

function showTooltipNear(node, html) {
  if (!els.tooltip || !node) return;
  const r = node.getBoundingClientRect();
  els.tooltip.innerHTML = html;
  els.tooltip.hidden = false;
  const tw = els.tooltip.offsetWidth || 200;
  const th = els.tooltip.offsetHeight || 60;
  const left = Math.min(window.innerWidth - tw - 12, Math.max(12, r.left + r.width / 2 - tw / 2));
  const top = Math.max(12, r.top - th - 10);
  els.tooltip.style.left = `${left}px`;
  els.tooltip.style.top = `${top}px`;
}

function moveTooltip(evt) {
  if (!els.tooltip || els.tooltip.hidden) return;
  const pad = 14;
  const tw = els.tooltip.offsetWidth || 200;
  const th = els.tooltip.offsetHeight || 60;
  let x = evt.clientX + pad;
  let y = evt.clientY - th - 10;
  if (x + tw > window.innerWidth - 10) x = evt.clientX - tw - pad;
  if (y < 10) y = evt.clientY + pad;
  els.tooltip.style.left = `${Math.max(10, x)}px`;
  els.tooltip.style.top = `${Math.max(10, y)}px`;
}

function hideTooltip() {
  if (els.tooltip) els.tooltip.hidden = true;
}

function bindTooltip(node, htmlFn) {
  node.setAttribute('tabindex', '0');
  node.style.cursor = 'pointer';
  node.addEventListener('mouseenter', (e) => showTooltip(e, htmlFn()));
  node.addEventListener('mousemove', moveTooltip);
  node.addEventListener('mouseleave', hideTooltip);
  node.addEventListener('focus', () => showTooltipNear(node, htmlFn()));
  node.addEventListener('blur', hideTooltip);
}

/* --------------------------------------------------------------------------
   Channel Toggle Helper [LH | LV | Both]
   -------------------------------------------------------------------------- */
function createChannelToggle(onChange) {
  const wrap = el('div', { class: 'model4-seg-toggle', role: 'group', 'aria-label': 'Radar channel filter' });
  const options = [
    { id: 'lh', label: 'LH' },
    { id: 'lv', label: 'LV' },
    { id: 'both', label: 'Both' }
  ];
  options.forEach((opt) => {
    const btn = el('button', {
      type: 'button',
      class: `model4-seg-btn ${state.channel === opt.id ? 'is-active' : ''}`,
      'aria-pressed': String(state.channel === opt.id),
      text: opt.label,
      onClick: () => {
        state.channel = opt.id;
        onChange();
      }
    });
    wrap.appendChild(btn);
  });
  return wrap;
}

/* --------------------------------------------------------------------------
   Interactive Chart Builders (Themed SVG with Legend Toggles & Tooltips)
   -------------------------------------------------------------------------- */
function createChartCard(title, subtitle, legendItems, renderFn) {
  const card = el('div', { class: 'model4-chart-card' });
  const head = el('div', { class: 'model4-chart-head' });
  const titleBox = el('div', {}, [
    el('h3', { class: 'model4-h3', text: title }),
    subtitle ? el('p', { class: 'model4-muted', text: subtitle }) : null
  ]);
  head.appendChild(titleBox);

  const hiddenSet = new Set();
  const svgWrap = el('div', { class: 'model4-svg-wrap' });

  if (legendItems && legendItems.length > 0) {
    const ul = el('ul', { class: 'model4-legend', 'aria-label': 'Chart series toggles' });
    legendItems.forEach((item) => {
      const btn = el('button', {
        type: 'button',
        class: 'model4-legend-btn',
        'aria-pressed': 'true',
        onClick: () => {
          if (hiddenSet.has(item.key)) hiddenSet.delete(item.key);
          else hiddenSet.add(item.key);
          const isHidden = hiddenSet.has(item.key);
          btn.classList.toggle('is-hidden', isHidden);
          btn.setAttribute('aria-pressed', String(!isHidden));
          redraw();
        }
      }, [
        el('span', { class: 'model4-legend-swatch', style: `background-color: ${item.color};` }),
        document.createTextNode(item.label)
      ]);
      ul.appendChild(el('li', {}, btn));
    });
    head.appendChild(ul);
  }

  function redraw() {
    svgWrap.innerHTML = '';
    svgWrap.appendChild(renderFn(hiddenSet));
  }

  card.append(head, svgWrap);
  redraw();
  return card;
}

function buildDonutChart(title, subtitle, segments) {
  const legendItems = segments.map((s) => ({ key: String(s.code), label: s.label, color: s.color }));
  return createChartCard(title, subtitle, legendItems, (hidden) => {
    const visible = segments.filter((s) => !hidden.has(String(s.code)));
    const visTotal = visible.reduce((acc, s) => acc + s.count, 0);

    const sEl = svg('svg', {
      class: 'model4-svg',
      viewBox: '0 0 420 230',
      role: 'img',
      'aria-label': title
    });

    const cx = 118;
    const cy = 115;
    const r = 74;
    const strokeW = 28;
    const circ = 2 * Math.PI * r;

    sEl.appendChild(svg('circle', {
      cx, cy, r, fill: 'none', stroke: COLORS.grid, 'stroke-width': strokeW
    }));

    let offset = 0;
    visible.forEach((seg) => {
      const frac = visTotal > 0 ? seg.count / visTotal : 0;
      const dash = frac * circ;
      const arc = svg('circle', {
        cx, cy, r,
        fill: 'none',
        stroke: seg.color,
        'stroke-width': strokeW,
        'stroke-dasharray': `${dash} ${circ - dash}`,
        'stroke-dashoffset': -offset,
        transform: `rotate(-90 ${cx} ${cy})`,
        class: 'model4-anim-mark'
      });
      const pctAll = ((seg.count / MODEL4_DATA.studyArea.validityMask.total) * 100).toFixed(2);
      bindTooltip(arc, () => `<strong>${seg.label}</strong><br>${fmtInt(seg.count)} px (${pctAll}% of ROI)`);
      sEl.appendChild(arc);
      offset += dash;
    });

    sEl.appendChild(svg('text', {
      x: cx, y: cy - 4, 'text-anchor': 'middle', fill: COLORS.cream,
      'font-size': 15, 'font-weight': 700, 'font-family': 'ui-monospace, monospace'
    }, fmtInt(visTotal)));
    sEl.appendChild(svg('text', {
      x: cx, y: cy + 14, 'text-anchor': 'middle', fill: COLORS.muted,
      'font-size': 10.5
    }, visible.length === segments.length ? 'ROI pixels' : 'visible px'));

    // Side numeric breakdown
    segments.forEach((seg, idx) => {
      const y = 66 + idx * 44;
      const isOff = hidden.has(String(seg.code));
      sEl.appendChild(svg('rect', {
        x: 226, y: y - 10, width: 10, height: 10, rx: 3,
        fill: seg.color, opacity: isOff ? 0.25 : 1
      }));
      sEl.appendChild(svg('text', {
        x: 244, y: y - 1, fill: isOff ? COLORS.muted : COLORS.cream,
        'font-size': 12.5, 'font-weight': 600
      }, seg.label));
      const pct = ((seg.count / MODEL4_DATA.studyArea.validityMask.total) * 100).toFixed(1);
      sEl.appendChild(svg('text', {
        x: 244, y: y + 15, fill: COLORS.muted,
        'font-size': 11.5, 'font-family': 'ui-monospace, monospace'
      }, `${fmtInt(seg.count)} px (${pct}%)`));
    });

    return sEl;
  });
}

function buildHorizontalBarsChart(title, subtitle, rows, options = {}) {
  const maxVal = options.maxVal ?? Math.max(...rows.map((r) => r.value), 1);
  const unit = options.unit || '';
  const fmt = options.format || ((v) => fmtInt(v));

  return createChartCard(title, subtitle, null, () => {
    const rowH = 44;
    const padL = options.padL || 155;
    const padR = 88;
    const padT = 18;
    const w = 520;
    const chartW = w - padL - padR;
    const h = padT + rows.length * rowH + 16;

    const sEl = svg('svg', {
      class: 'model4-svg',
      viewBox: `0 0 ${w} ${h}`,
      role: 'img',
      'aria-label': title
    });

    // Subtle vertical grid lines
    [0.25, 0.5, 0.75, 1].forEach((f) => {
      const gx = padL + f * chartW;
      sEl.appendChild(svg('line', {
        x1: gx, y1: padT - 6, x2: gx, y2: h - 14,
        stroke: COLORS.grid, 'stroke-width': 1, 'stroke-dasharray': '3 4'
      }));
    });

    rows.forEach((r, i) => {
      const y = padT + i * rowH;
      const barW = Math.max(3, (r.value / maxVal) * chartW);

      sEl.appendChild(svg('text', {
        x: padL - 10, y: y + 19, 'text-anchor': 'end',
        fill: r.warn ? '#f0ab8d' : COLORS.cream,
        'font-size': 11.5, 'font-weight': 500
      }, r.label));

      sEl.appendChild(svg('rect', {
        x: padL, y: y + 6, width: chartW, height: 18, rx: 9,
        fill: '#18233A'
      }));

      const bar = svg('rect', {
        x: padL, y: y + 6, width: barW, height: 18, rx: 9,
        fill: r.color || COLORS.gold,
        opacity: r.warn ? 0.72 : 1,
        class: 'model4-anim-mark'
      });
      if (r.warn) {
        bar.setAttribute('stroke', COLORS.coral);
        bar.setAttribute('stroke-width', '1.5');
        bar.setAttribute('stroke-dasharray', '4 3');
      }
      bindTooltip(bar, () => r.tooltip || `<strong>${r.label}</strong><br>${fmt(r.value)}${unit}`);
      sEl.appendChild(bar);

      sEl.appendChild(svg('text', {
        x: padL + chartW + 10, y: y + 19,
        fill: r.warn ? '#f0ab8d' : COLORS.body,
        'font-size': 11.5, 'font-family': 'ui-monospace, monospace', 'font-weight': 600
      }, `${fmt(r.value)}${unit}${r.warn ? ' *' : ''}`));
    });

    return sEl;
  });
}

function buildGroupedBarsChart(title, subtitle, categories, seriesList, options = {}) {
  const legendItems = seriesList.map((s) => ({ key: s.key, label: s.label, color: s.color }));
  const fmt = options.format || ((v) => v.toFixed(4));
  const unit = options.unit || '';

  return createChartCard(title, subtitle, legendItems, (hidden) => {
    const activeSeries = seriesList.filter((s) => !hidden.has(s.key));
    const w = 520;
    const h = 250;
    const padL = 54;
    const padR = 18;
    const padT = 24;
    const padB = 42;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const vals = [];
    categories.forEach((_, ci) => {
      activeSeries.forEach((s) => vals.push(s.values[ci]));
    });
    const rawMax = vals.length ? Math.max(...vals) : 1;
    const yMax = options.yMax || rawMax * 1.18;
    const yMin = options.yMin ?? 0;

    const sEl = svg('svg', {
      class: 'model4-svg',
      viewBox: `0 0 ${w} ${h}`,
      role: 'img',
      'aria-label': title
    });

    // Horizontal gridlines
    const ticks = 4;
    for (let t = 0; t <= ticks; t++) {
      const frac = t / ticks;
      const val = yMin + frac * (yMax - yMin);
      const y = padT + plotH - frac * plotH;
      sEl.appendChild(svg('line', {
        x1: padL, y1: y, x2: w - padR, y2: y,
        stroke: COLORS.grid, 'stroke-width': 1
      }));
      sEl.appendChild(svg('text', {
        x: padL - 8, y: y + 4, 'text-anchor': 'end',
        fill: COLORS.muted, 'font-size': 10.5, 'font-family': 'ui-monospace, monospace'
      }, options.tickFormat ? options.tickFormat(val) : val.toFixed(2)));
    }

    const catW = plotW / Math.max(1, categories.length);
    const groupW = Math.min(catW * 0.72, activeSeries.length * 46);
    const barW = activeSeries.length > 0 ? Math.max(14, (groupW - (activeSeries.length - 1) * 6) / activeSeries.length) : 20;

    categories.forEach((cat, ci) => {
      const centerX = padL + catW * (ci + 0.5);
      const totalGroupW = activeSeries.length * barW + Math.max(0, activeSeries.length - 1) * 6;
      const startX = centerX - totalGroupW / 2;

      sEl.appendChild(svg('text', {
        x: centerX, y: h - 14, 'text-anchor': 'middle',
        fill: COLORS.cream, 'font-size': 12, 'font-weight': 600
      }, cat));

      activeSeries.forEach((s, si) => {
        const val = s.values[ci];
        const frac = (val - yMin) / Math.max(1e-9, yMax - yMin);
        const bh = Math.max(3, frac * plotH);
        const bx = startX + si * (barW + 6);
        const by = padT + plotH - bh;

        const rect = svg('rect', {
          x: bx, y: by, width: barW, height: bh, rx: 5,
          fill: s.color, class: 'model4-anim-mark'
        });
        bindTooltip(rect, () => `<strong>${cat} · ${s.label}</strong><br>${fmt(val)}${unit}`);
        sEl.appendChild(rect);

        sEl.appendChild(svg('text', {
          x: bx + barW / 2, y: by - 6, 'text-anchor': 'middle',
          fill: COLORS.cream, 'font-size': 10.5, 'font-family': 'ui-monospace, monospace'
        }, fmt(val)));
      });
    });

    return sEl;
  });
}

/* --------------------------------------------------------------------------
   Slide Renderers (S0 to S10)
   -------------------------------------------------------------------------- */
function renderS0() {
  const { meta } = MODEL4_DATA;
  const wrap = el('div', { class: 'model4-slide-body' });

  const hero = el('div', { class: 'model4-hero-wrap' }, [
    el('div', { class: 'model4-hero-copy' }, [
      el('span', { class: 'model4-tag-chip', text: meta.tag }),
      el('h1', { class: 'model4-h1', text: meta.title }),
      el('p', { class: 'model4-lead', text: meta.subtitle }),
      el('div', { class: 'model4-callout', text: meta.heroDisclaimer }),
      el('button', {
        type: 'button',
        class: 'model4-pill-btn model4-pill-btn--gold',
        text: 'Begin walkthrough →',
        onClick: () => goToSlide(1)
      })
    ]),
    el('div', { class: 'model4-hero-orbit', 'aria-hidden': 'true' }, [
      el('span', { class: 'model4-orbit-ring' }),
      el('span', { class: 'model4-orbit-ring-inner' }),
      el('img', { class: 'model4-orbit-moon', src: '../assets/moon/moon_color_2k.jpg', alt: '' }),
      el('div', { class: 'model4-orbit-track' }, [
        el('span', { class: 'model4-orbit-node' })
      ])
    ])
  ]);

  const statsRow = el('div', { class: 'model4-hero-stats' },
    meta.heroStats.map((s) => el('span', { class: 'model4-stat-chip', text: s }))
  );

  wrap.append(hero, statsRow);
  return wrap;
}

function renderS1() {
  const wrap = el('div', { class: 'model4-slide-body' });
  wrap.appendChild(el('div', { class: 'model4-slide-header' }, [
    el('div', { class: 'model4-slide-header-copy' }, [
      el('span', { class: 'model4-tag-chip', text: 'S1 · Motivation' }),
      el('h2', { class: 'model4-h2', text: 'The problem and the idea' })
    ])
  ]));

  const left = el('div', { class: 'model4-inset' }, [
    el('h3', { class: 'model4-h3', text: 'Why raw radar backscatter is ambiguous' }),
    el('p', {
      class: 'model4-copy',
      text: 'DFSAR sigma-zero depends simultaneously on surface roughness, elevation, local slope, regolith composition, observation geometry, speckle noise, and radiometric calibration. Because terrain strongly modulates backscatter, a bright or dark pixel is not automatically unusual.'
    }),
    el('div', { class: 'model4-formula-box' }, [
      el('span', { class: 'model4-muted', text: 'Core residual definition' }),
      el('strong', { text: 'Residual = Actual − Predicted' })
    ]),
    el('div', { class: 'model4-inset', style: 'background-color: #121B2D;' }, [
      el('span', { class: 'model4-tag-chip', text: 'Worked example (LH)' }),
      el('div', { class: 'model4-fact-grid' }, [
        el('div', { class: 'model4-fact-tile' }, [
          el('span', { class: 'model4-fact-label', text: 'Actual LH' }),
          el('span', { class: 'model4-fact-value model4-mono', text: '-10 dB' })
        ]),
        el('div', { class: 'model4-fact-tile' }, [
          el('span', { class: 'model4-fact-label', text: 'Predicted LH' }),
          el('span', { class: 'model4-fact-value model4-mono', text: '-13 dB' })
        ]),
        el('div', { class: 'model4-fact-tile' }, [
          el('span', { class: 'model4-fact-label', text: 'Residual' }),
          el('span', { class: 'model4-fact-value model4-mono', style: 'color: #D9825B;', text: '+3 dB' })
        ])
      ]),
      el('p', {
        class: 'model4-muted',
        text: 'Positive residual (+3 dB): actual backscatter is higher than terrain features predicted.'
      })
    ])
  ]);

  // Animated mini-diagram SVG
  const diagSvg = svg('svg', {
    class: 'model4-svg',
    viewBox: '0 0 480 285',
    role: 'img',
    'aria-label': 'Terrain features enter ML model to predict expected radar; actual minus expected yields residual'
  });

  const boxes = [
    { x: 16, y: 24, w: 138, h: 78, title: 'Terrain features', sub: 'Elevation · Slope · Roughness', stroke: COLORS.slateBlue },
    { x: 184, y: 24, w: 120, h: 78, title: 'ML model', sub: 'RF / XGBoost', stroke: COLORS.gold },
    { x: 334, y: 24, w: 130, h: 78, title: 'Expected radar', sub: 'Predicted LH, LV', stroke: COLORS.slateBlue },
    { x: 16, y: 170, w: 138, h: 76, title: 'Actual DFSAR', sub: 'Observed LH, LV (dB)', stroke: COLORS.cream },
    { x: 184, y: 170, w: 120, h: 76, title: 'Actual − Expected', sub: 'Residual (dB)', stroke: COLORS.gold },
    { x: 334, y: 170, w: 130, h: 76, title: 'Large |Residual|', sub: 'Not explained by terrain', stroke: COLORS.coral }
  ];

  // Animated connector lines
  const paths = [
    'M 154 63 L 184 63',
    'M 304 63 L 334 63',
    'M 399 102 L 399 136 L 244 136 L 244 170',
    'M 154 208 L 184 208',
    'M 304 208 L 334 208'
  ];
  paths.forEach((d) => {
    diagSvg.appendChild(svg('path', {
      d, fill: 'none', stroke: COLORS.gold, 'stroke-width': 2, class: 'model4-flow-dash'
    }));
  });

  boxes.forEach((b) => {
    diagSvg.appendChild(svg('rect', {
      x: b.x, y: b.y, width: b.w, height: b.h, rx: 12,
      fill: COLORS.surface, stroke: b.stroke, 'stroke-width': 1.5
    }));
    diagSvg.appendChild(svg('text', {
      x: b.x + b.w / 2, y: b.y + 34, 'text-anchor': 'middle',
      fill: COLORS.cream, 'font-size': 12.5, 'font-weight': 600
    }, b.title));
    diagSvg.appendChild(svg('text', {
      x: b.x + b.w / 2, y: b.y + 53, 'text-anchor': 'middle',
      fill: COLORS.muted, 'font-size': 10.5
    }, b.sub));
  });

  const right = el('div', { class: 'model4-chart-card' }, [
    el('h3', { class: 'model4-h3', text: 'Terrain-conditioned attribution loop' }),
    el('p', { class: 'model4-muted', text: 'Predict expected backscatter from terrain alone, then isolate what terrain cannot explain.' }),
    el('div', { class: 'model4-svg-wrap' }, diagSvg)
  ]);

  wrap.appendChild(el('div', { class: 'model4-grid-2' }, [left, right]));
  return wrap;
}

function renderS2() {
  const { studyArea } = MODEL4_DATA;
  const wrap = el('div', { class: 'model4-slide-body' });

  wrap.appendChild(el('div', { class: 'model4-slide-header' }, [
    el('div', { class: 'model4-slide-header-copy' }, [
      el('span', { class: 'model4-tag-chip', text: 'S2 · Study Area & Data' }),
      el('h2', { class: 'model4-h2', text: 'Faustini crater ROI and pixel filtering' })
    ])
  ]));

  // Fact grid
  wrap.appendChild(el('div', { class: 'model4-fact-grid' },
    studyArea.facts.map((f) => el('div', { class: 'model4-fact-tile' }, [
      el('span', { class: 'model4-fact-label', text: f.label }),
      el('span', { class: 'model4-fact-value', text: f.value })
    ]))
  ));

  // Dataset cards
  wrap.appendChild(el('div', { class: 'model4-grid-3' },
    studyArea.datasets.map((d) => el('div', { class: 'model4-inset' }, [
      el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;' }, [
        el('h3', { class: 'model4-h3', text: d.name }),
        el('span', {
          class: `model4-tag-chip ${d.name === 'OHRC' ? 'model4-tag-chip--muted' : ''}`,
          text: d.role
        })
      ]),
      el('p', { class: 'model4-muted', text: d.detail })
    ]))
  ));

  // Charts row: Donut + Funnel
  const donut = buildDonutChart(
    'Validity-mask values in the ROI',
    `Total ROI pixels: ${fmtInt(studyArea.validityMask.total)}`,
    studyArea.validityMask.segments
  );

  const funnel = buildHorizontalBarsChart(
    'Pixel filtering funnel',
    'From ROI circle to final valid training/validation pool',
    studyArea.funnel.map((f) => ({
      label: f.label,
      value: f.count,
      color: f.color,
      tooltip: `<strong>${f.label}</strong><br>${fmtInt(f.count)} pixels (${((f.count / 2608279) * 100).toFixed(2)}% of ROI)`
    })),
    { padL: 185, maxVal: 2608279 }
  );

  wrap.appendChild(el('div', { class: 'model4-grid-2' }, [donut, funnel]));

  // Band table
  const tbody = el('tbody', {},
    studyArea.bands.map((b) => el('tr', { class: b.used ? '' : 'is-muted-row' }, [
      el('td', { class: 'model4-mono', text: b.band }),
      el('td', { text: b.name }),
      el('td', { class: 'model4-mono', text: b.unit }),
      el('td', { text: b.role })
    ]))
  );

  wrap.appendChild(el('div', { class: 'model4-table-wrap' }, [
    el('table', { class: 'model4-table' }, [
      el('thead', {}, el('tr', {}, [
        el('th', { text: 'Band' }),
        el('th', { text: 'Layer' }),
        el('th', { text: 'Unit' }),
        el('th', { text: 'Role in Model 4' })
      ])),
      tbody
    ])
  ]));

  wrap.appendChild(el('div', { class: 'model4-callout', text: studyArea.ncxlNote }));
  return wrap;
}

function renderS3() {
  const { ioSpec } = MODEL4_DATA;
  const wrap = el('div', { class: 'model4-slide-body' });

  wrap.appendChild(el('div', { class: 'model4-slide-header' }, [
    el('div', { class: 'model4-slide-header-copy' }, [
      el('span', { class: 'model4-tag-chip', text: 'S3 · Key Architecture' }),
      el('h2', { class: 'model4-h2', text: 'Inputs and outputs of the model' })
    ])
  ]));

  const inputsCol = el('div', { class: 'model4-inset' }, [
    el('span', { class: 'model4-tag-chip', text: 'Terrain inputs (X)' }),
    ...ioSpec.inputs.map((inp) => el('div', { class: 'model4-io-card' }, [
      el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:6px;' }, [
        el('strong', { style: 'color:#EDE6D3;', text: inp.name }),
        el('span', { class: 'model4-mono model4-muted', text: `${inp.band} · ${inp.unit}` })
      ]),
      el('div', { class: 'model4-mono', style: 'color:#C2A25F;font-size:0.82rem;', text: `Range: ${inp.range}` }),
      el('p', { class: 'model4-muted', text: inp.detail })
    ]))
  ]);

  const modelCol = el('div', { class: 'model4-inset', style: 'justify-content:space-between;' }, [
    el('div', { class: 'model4-io-card model4-io-card--model' }, [
      el('span', { class: 'model4-tag-chip', text: 'Model block' }),
      el('h3', { class: 'model4-h3', style: 'margin-top:6px;', text: ioSpec.modelBlock.title }),
      el('p', { class: 'model4-copy', text: ioSpec.modelBlock.note })
    ]),
    el('div', { class: 'model4-io-card' }, [
      el('span', { class: 'model4-tag-chip', text: 'Targets (y)' }),
      ...ioSpec.targets.map((t) => el('div', { style: 'padding-top:6px;border-top:1px solid #243049;' }, [
        el('div', { style: 'display:flex;justify-content:space-between;gap:6px;' }, [
          el('strong', { style: 'color:#EDE6D3;font-size:0.86rem;', text: t.name }),
          el('span', { class: 'model4-mono model4-muted', text: `${t.band} · ${t.unit}` })
        ]),
        el('div', { class: 'model4-mono', style: 'color:#6F8FB8;font-size:0.8rem;', text: `Range: ${t.range}` }),
        el('p', { class: 'model4-muted', text: t.detail })
      ]))
    ])
  ]);

  const outputsCol = el('div', { class: 'model4-inset' }, [
    el('span', { class: 'model4-tag-chip', text: 'Model outputs' }),
    el('ul', { style: 'margin:6px 0 0;padding-left:18px;display:flex;flex-direction:column;gap:8px;color:#EDE6D3;font-size:0.88rem;' },
      ioSpec.outputs.map((out) => el('li', { text: out }))
    )
  ]);

  wrap.appendChild(el('div', { class: 'model4-arch-grid' }, [
    inputsCol,
    el('div', { class: 'model4-arch-arrow', 'aria-hidden': 'true', text: '→' }),
    modelCol,
    el('div', { class: 'model4-arch-arrow', 'aria-hidden': 'true', text: '→' }),
    outputsCol
  ]));

  wrap.appendChild(el('div', { class: 'model4-inset' }, [
    el('span', { class: 'model4-muted', text: 'Not used as inputs:' }),
    el('div', { class: 'model4-chip-row' },
      ioSpec.excluded.map((ex) => el('span', { class: 'model4-excl-chip', text: ex }))
    )
  ]));

  return wrap;
}

function stopPipelinePlayback() {
  if (state.pipeTimer) {
    clearInterval(state.pipeTimer);
    state.pipeTimer = null;
  }
}

function renderS4() {
  const steps = MODEL4_DATA.pipelineSteps;
  const wrap = el('div', { class: 'model4-slide-body' });

  const playBtn = el('button', {
    type: 'button',
    class: 'model4-pill-btn model4-pill-btn--gold',
    style: 'padding: 6px 15px; font-size: 0.8125rem;',
    text: state.pipeTimer ? 'Pause' : 'Play'
  });

  const resetBtn = el('button', {
    type: 'button',
    class: 'model4-pill-btn',
    text: 'Reset'
  });

  wrap.appendChild(el('div', { class: 'model4-slide-header' }, [
    el('div', { class: 'model4-slide-header-copy' }, [
      el('span', { class: 'model4-tag-chip', text: 'S4 · Animated Pipeline' }),
      el('h2', { class: 'model4-h2', text: 'Model flow (11 steps)' })
    ]),
    el('div', { class: 'model4-btn-group' }, [playBtn, resetBtn])
  ]));

  const grid = el('div', { class: 'model4-pipeline-grid' });
  const pop = el('div', { class: 'model4-pipe-popover', role: 'region', 'aria-live': 'polite' });

  function syncPipelineUI() {
    grid.innerHTML = '';
    steps.forEach((st) => {
      const isLit = st.step === state.pipeSelected;
      const isVisited = st.step < state.pipeSelected;
      const btn = el('button', {
        type: 'button',
        class: `model4-pipe-node ${isLit ? 'is-lit' : ''} ${isVisited ? 'is-visited' : ''}`,
        'aria-pressed': String(isLit),
        onClick: () => {
          stopPipelinePlayback();
          playBtn.textContent = 'Play';
          state.pipeSelected = st.step;
          syncPipelineUI();
        }
      }, [
        el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:6px;' }, [
          el('span', { class: 'model4-pipe-num', text: String(st.step) }),
          el('span', { class: 'model4-mono model4-muted', style: 'font-size:0.7rem;', text: st.short })
        ]),
        el('span', { class: 'model4-pipe-title', text: st.title })
      ]);
      grid.appendChild(btn);
    });

    const active = steps.find((s) => s.step === state.pipeSelected) || steps[0];
    pop.innerHTML = '';
    pop.append(
      el('span', { class: 'model4-tag-chip', text: `Step ${active.step} of ${steps.length} · ${active.short}` }),
      el('h3', { class: 'model4-h3', text: active.title }),
      el('p', { class: 'model4-copy', text: active.detail })
    );
  }

  playBtn.addEventListener('click', () => {
    if (state.pipeTimer) {
      stopPipelinePlayback();
      playBtn.textContent = 'Play';
      return;
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      state.pipeSelected = state.pipeSelected >= steps.length ? 1 : state.pipeSelected + 1;
      syncPipelineUI();
      return;
    }
    if (state.pipeSelected >= steps.length) state.pipeSelected = 1;
    syncPipelineUI();
    playBtn.textContent = 'Pause';
    state.pipeTimer = setInterval(() => {
      if (state.pipeSelected >= steps.length) {
        stopPipelinePlayback();
        playBtn.textContent = 'Play';
        return;
      }
      state.pipeSelected += 1;
      syncPipelineUI();
    }, 850);
  });

  resetBtn.addEventListener('click', () => {
    stopPipelinePlayback();
    playBtn.textContent = 'Play';
    state.pipeSelected = 1;
    syncPipelineUI();
  });

  syncPipelineUI();
  wrap.append(grid, pop);
  return wrap;
}

function renderS5() {
  const { spatialSplit, blocks } = MODEL4_DATA;
  const wrap = el('div', { class: 'model4-slide-body' });

  wrap.appendChild(el('div', { class: 'model4-slide-header' }, [
    el('div', { class: 'model4-slide-header-copy' }, [
      el('span', { class: 'model4-tag-chip', text: 'S5 · Spatial Validation' }),
      el('h2', { class: 'model4-h2', text: 'Spatial block validation' })
    ])
  ]));

  wrap.appendChild(el('div', { class: 'model4-callout', text: 'Nearby pixels share local terrain and radar viewing geometry, so a random pixel split leaks spatial similarity and inflates accuracy. Holding out entire 5 km (250 px) spatial blocks tests generalisation to unseen ground.' }));

  wrap.appendChild(el('div', { class: 'model4-fact-grid' }, [
    el('div', { class: 'model4-fact-tile' }, [
      el('span', { class: 'model4-fact-label', text: 'Valid pixel pool' }),
      el('span', { class: 'model4-fact-value model4-mono', text: fmtInt(spatialSplit.validPool) })
    ]),
    el('div', { class: 'model4-fact-tile' }, [
      el('span', { class: 'model4-fact-label', text: 'Training pool' }),
      el('span', { class: 'model4-fact-value model4-mono', text: `${fmtInt(spatialSplit.trainPool)} (${fmtInt(spatialSplit.trainSampled)} sampled)` })
    ]),
    el('div', { class: 'model4-fact-tile' }, [
      el('span', { class: 'model4-fact-label', text: 'Validation pool' }),
      el('span', { class: 'model4-fact-value model4-mono', text: `${fmtInt(spatialSplit.validationPixels)} (${spatialSplit.validationPct}%)` })
    ]),
    el('div', { class: 'model4-fact-tile' }, [
      el('span', { class: 'model4-fact-label', text: 'Spatial blocks' }),
      el('span', { class: 'model4-fact-value model4-mono', text: `${spatialSplit.totalBlocks} total (${spatialSplit.trainBlocks} train, ${spatialSplit.valBlocks} val)` })
    ]),
    el('div', { class: 'model4-fact-tile' }, [
      el('span', { class: 'model4-fact-label', text: 'Block size' }),
      el('span', { class: 'model4-fact-value model4-mono', text: `${spatialSplit.blockPixels} px = ${spatialSplit.blockKm} km` })
    ])
  ]));

  // Stacked split bar chart
  const splitChart = createChartCard(
    'Dataset partition of the 592,613 valid pixels',
    '150,000 pixels randomly sampled from the 430,379 training pool; 162,234 held out across 5 validation blocks',
    null,
    () => {
      const sEl = svg('svg', { class: 'model4-svg', viewBox: '0 0 640 120', role: 'img', 'aria-label': 'Valid pool partition stacked bar' });
      const total = spatialSplit.validPool;
      const w = 600;
      const x0 = 20;
      const y0 = 28;
      const bh = 34;

      const sampleW = (spatialSplit.trainSampled / total) * w;
      const restTrainW = ((spatialSplit.trainPool - spatialSplit.trainSampled) / total) * w;
      const valW = (spatialSplit.validationPixels / total) * w;

      const rSample = svg('rect', { x: x0, y: y0, width: sampleW, height: bh, rx: 6, fill: COLORS.slateBlue, class: 'model4-anim-mark' });
      const rRest = svg('rect', { x: x0 + sampleW + 2, y: y0, width: restTrainW - 2, height: bh, rx: 4, fill: '#354869', class: 'model4-anim-mark' });
      const rVal = svg('rect', { x: x0 + sampleW + restTrainW + 3, y: y0, width: valW - 3, height: bh, rx: 6, fill: COLORS.gold, class: 'model4-anim-mark' });

      bindTooltip(rSample, () => `<strong>Training sample</strong><br>${fmtInt(spatialSplit.trainSampled)} px sampled from 430,379 training pool`);
      bindTooltip(rRest, () => `<strong>Unsampled training pool</strong><br>${fmtInt(spatialSplit.trainPool - spatialSplit.trainSampled)} px (of ${fmtInt(spatialSplit.trainPool)} total in 19 train blocks)`);
      bindTooltip(rVal, () => `<strong>Held-out validation pool</strong><br>${fmtInt(spatialSplit.validationPixels)} px (27.4% across 5 blocks)`);

      sEl.append(rSample, rRest, rVal);
      sEl.appendChild(svg('text', { x: x0, y: 86, fill: COLORS.slateBlue, 'font-size': 11.5, 'font-family': 'ui-monospace, monospace' }, 'Training sample: 150,000'));
      sEl.appendChild(svg('text', { x: x0 + sampleW + 14, y: 86, fill: COLORS.body, 'font-size': 11.5, 'font-family': 'ui-monospace, monospace' }, 'Remaining train pool: 280,379'));
      sEl.appendChild(svg('text', { x: x0 + w, y: 86, 'text-anchor': 'end', fill: COLORS.gold, 'font-size': 11.5, 'font-family': 'ui-monospace, monospace' }, 'Validation: 162,234 (27.4%)'));
      return sEl;
    }
  );

  // Validation pixels per block bar chart + table
  const blockBar = buildHorizontalBarsChart(
    'Validation pixels per held-out block',
    'Block (3, 1) contains only 10 pixels',
    blocks.map((b) => ({
      label: `Block (${b.block_row}, ${b.block_col})`,
      value: b.validation_pixels,
      color: b.unreliable ? COLORS.coral : COLORS.slateBlue,
      warn: b.unreliable,
      tooltip: `<strong>Block (${b.block_row}, ${b.block_col})</strong><br>${fmtInt(b.validation_pixels)} validation pixels${b.unreliable ? '<br><em>Tiny 10-pixel block — rate is unreliable</em>' : ''}`
    })),
    { padL: 110 }
  );

  const blockTable = el('div', { class: 'model4-table-wrap' }, [
    el('table', { class: 'model4-table' }, [
      el('thead', {}, el('tr', {}, [
        el('th', { text: 'Block (row, col)' }),
        el('th', { text: 'Validation px' }),
        el('th', { text: 'Note' })
      ])),
      el('tbody', {}, blocks.map((b) => el('tr', { class: b.unreliable ? 'is-highlight-row' : '' }, [
        el('td', { class: 'model4-mono', text: `(${b.block_row}, ${b.block_col})` }),
        el('td', { class: 'model4-mono', text: fmtInt(b.validation_pixels) }),
        el('td', {}, b.unreliable
          ? el('span', { class: 'model4-tag-chip model4-tag-chip--coral', text: 'Only 10 px — unreliable' })
          : el('span', { class: 'model4-muted', text: 'Held-out 5 km block' }))
      ])))
    ])
  ]);

  wrap.append(splitChart, el('div', { class: 'model4-grid-2' }, [blockBar, blockTable]));
  return wrap;
}

function renderS6() {
  const { performance, hyperparameters } = MODEL4_DATA;
  const wrap = el('div', { class: 'model4-slide-body' });

  const header = el('div', { class: 'model4-slide-header' }, [
    el('div', { class: 'model4-slide-header-copy' }, [
      el('span', { class: 'model4-tag-chip', text: 'S6 · Model Comparison' }),
      el('h2', { class: 'model4-h2', text: 'Model comparison: Random Forest vs XGBoost' })
    ]),
    createChannelToggle(() => renderCurrentSlide())
  ]);
  wrap.appendChild(header);

  const channels = state.channel === 'both' ? ['LH', 'LV'] : [state.channel.toUpperCase()];
  const getVal = (ch, model, key) => performance.find((r) => r.channel === ch && r.model === model)[key];

  // Chart 1: MAE & RMSE
  const errCats = [];
  const rfErr = [];
  const xgbErr = [];
  channels.forEach((ch) => {
    errCats.push(`${ch} MAE`);
    rfErr.push(getVal(ch, 'RandomForest', 'MAE'));
    xgbErr.push(getVal(ch, 'XGBoost', 'MAE'));
    errCats.push(`${ch} RMSE`);
    rfErr.push(getVal(ch, 'RandomForest', 'RMSE'));
    xgbErr.push(getVal(ch, 'XGBoost', 'RMSE'));
  });

  const errChart = buildGroupedBarsChart(
    'Validation error: MAE and RMSE (dB, lower is better)',
    'Evaluated on the 162,234 held-out validation pixels',
    errCats,
    [
      { key: 'rf', label: 'Random Forest', color: COLORS.slateBlue, values: rfErr },
      { key: 'xgb', label: 'XGBoost (selected)', color: COLORS.gold, values: xgbErr }
    ],
    { unit: ' dB', yMax: 3.1 }
  );

  // Chart 2: R2
  const r2Chart = buildGroupedBarsChart(
    'Explained variance: R² (higher is better)',
    'Winner badge: XGBoost on both LH and LV',
    channels,
    [
      { key: 'rf', label: 'Random Forest', color: COLORS.slateBlue, values: channels.map((c) => getVal(c, 'RandomForest', 'R2')) },
      { key: 'xgb', label: 'XGBoost (selected)', color: COLORS.gold, values: channels.map((c) => getVal(c, 'XGBoost', 'R2')) }
    ],
    { yMax: 0.44 }
  );

  // Chart 3: Train time & File size
  const timeChart = buildGroupedBarsChart(
    'Training time (s)',
    '~35 s for Random Forest vs ~2 s for XGBoost',
    channels,
    [
      { key: 'rf', label: 'Random Forest', color: COLORS.slateBlue, values: channels.map((c) => getVal(c, 'RandomForest', 'train_s')) },
      { key: 'xgb', label: 'XGBoost', color: COLORS.gold, values: channels.map((c) => getVal(c, 'XGBoost', 'train_s')) }
    ],
    { format: (v) => v.toFixed(2), unit: ' s', tickFormat: (v) => `${v.toFixed(0)}s` }
  );

  const sizeChart = buildGroupedBarsChart(
    'Model file size (MB)',
    '~97 MB for Random Forest vs ~3.7 MB for XGBoost',
    channels,
    [
      { key: 'rf', label: 'Random Forest', color: COLORS.slateBlue, values: channels.map((c) => getVal(c, 'RandomForest', 'file_MB')) },
      { key: 'xgb', label: 'XGBoost', color: COLORS.gold, values: channels.map((c) => getVal(c, 'XGBoost', 'file_MB')) }
    ],
    { format: (v) => v.toFixed(2), unit: ' MB', tickFormat: (v) => `${v.toFixed(0)}` }
  );

  wrap.appendChild(el('div', { class: 'model4-grid-2' }, [errChart, r2Chart]));
  wrap.appendChild(el('div', { class: 'model4-grid-2' }, [timeChart, sizeChart]));

  // Hyperparameter cards
  const hpCard = (title, badge, pairs) => el('div', { class: 'model4-inset' }, [
    el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;' }, [
      el('h3', { class: 'model4-h3', text: title }),
      el('span', { class: `model4-tag-chip ${badge === 'Selected' ? '' : 'model4-tag-chip--muted'}`, text: badge })
    ]),
    el('div', { class: 'model4-table-wrap' }, [
      el('table', { class: 'model4-table' }, [
        el('tbody', {}, pairs.map(([k, v]) => el('tr', {}, [
          el('td', { class: 'model4-mono', style: 'color:#8793A8;', text: k }),
          el('td', { class: 'model4-mono', text: v })
        ])))
      ])
    ])
  ]);

  wrap.appendChild(el('div', { class: 'model4-grid-2' }, [
    hpCard('Random Forest hyperparameters', 'Baseline', hyperparameters.rf),
    hpCard('XGBoost hyperparameters', 'Selected', hyperparameters.xgb)
  ]));

  wrap.appendChild(el('div', {
    class: 'model4-callout',
    text: 'XGBoost is slightly better on both channels, but R² of 0.34 (LH) and 0.37 (LV) means terrain explains only part of the radar variation.'
  }));

  return wrap;
}

function renderS7() {
  const { residuals } = MODEL4_DATA;
  const wrap = el('div', { class: 'model4-slide-body' });

  wrap.appendChild(el('div', { class: 'model4-slide-header' }, [
    el('div', { class: 'model4-slide-header-copy' }, [
      el('span', { class: 'model4-tag-chip', text: 'S7 · Residuals & Flags' }),
      el('h2', { class: 'model4-h2', text: 'Residuals and anomaly detection' })
    ]),
    el('span', {
      class: 'model4-tag-chip',
      text: '3,805 of 162,234 validation pixels (2.35%) flagged'
    })
  ]));

  // Formulas + Interactive Residual Calculator
  const formulaCard = el('div', { class: 'model4-inset' }, [
    el('h3', { class: 'model4-h3', text: 'Residual and robust Z-score formulas' }),
    el('div', { class: 'model4-formula-box' }, [
      el('div', { text: 'Residual = Actual − Predicted' }),
      el('div', { text: 'Robust Z = (Residual − median) / (1.4826 × MAD)' }),
      el('div', { style: 'color:#C2A25F;', text: 'Anomaly flag if |Robust Z| ≥ 3' })
    ]),
    el('p', {
      class: 'model4-muted',
      text: 'MAD is the median absolute deviation from the median; 1.4826 scales MAD to match a normal standard deviation.'
    }),
    el('div', { class: 'model4-table-wrap' }, [
      el('table', { class: 'model4-table' }, [
        el('thead', {}, el('tr', {}, [
          el('th', { text: 'Channel (validation)' }),
          el('th', { text: 'Mean (dB)' }),
          el('th', { text: 'Median (dB)' }),
          el('th', { text: 'Std (dB)' })
        ])),
        el('tbody', {}, residuals.stats.map((s) => el('tr', {}, [
          el('td', { class: 'model4-mono', text: s.channel }),
          el('td', { class: 'model4-mono', text: s.mean.toFixed(4) }),
          el('td', { class: 'model4-mono', text: s.median.toFixed(4) }),
          el('td', { class: 'model4-mono', text: s.std.toFixed(4) })
        ])))
      ])
    ])
  ]);

  const calcOut = el('div', { class: 'model4-calc-output' });
  const calcDir = el('p', { class: 'model4-muted' });

  function updateCalc() {
    const res = state.calcActual - state.calcPredicted;
    const sign = res > 0 ? '+' : '';
    const color = res > 0 ? COLORS.coral : res < 0 ? COLORS.coolBlue : COLORS.cream;
    calcOut.innerHTML = '';
    calcOut.append(
      el('span', { class: 'model4-fact-label', text: 'Residual (dB)' }),
      el('strong', { class: 'model4-mono', style: `font-size:1.15rem;color:${color};`, text: `${sign}${res.toFixed(2)} dB` })
    );
    if (res > 0) {
      calcDir.textContent = 'Actual backscatter is higher than terrain predicted (positive residual).';
    } else if (res < 0) {
      calcDir.textContent = 'Actual backscatter is lower than terrain predicted (negative residual).';
    } else {
      calcDir.textContent = 'Actual backscatter equals terrain prediction (zero residual).';
    }
  }

  const inActual = el('input', {
    type: 'number', step: '0.1', class: 'model4-num-input', value: state.calcActual,
    'aria-label': 'Actual sigma-zero in dB',
    onInput: (e) => {
      const v = Number(e.target.value);
      if (Number.isFinite(v)) { state.calcActual = v; updateCalc(); }
    }
  });

  const inPred = el('input', {
    type: 'number', step: '0.1', class: 'model4-num-input', value: state.calcPredicted,
    'aria-label': 'Predicted sigma-zero in dB',
    onInput: (e) => {
      const v = Number(e.target.value);
      if (Number.isFinite(v)) { state.calcPredicted = v; updateCalc(); }
    }
  });
  updateCalc();

  const calcCard = el('div', { class: 'model4-inset' }, [
    el('h3', { class: 'model4-h3', text: 'Interactive residual calculator' }),
    el('p', { class: 'model4-muted', text: 'Test how Actual − Predicted produces signed residuals (pre-filled with -10 and -13 dB).' }),
    el('div', { class: 'model4-calc-grid' }, [
      el('label', { class: 'model4-input-label' }, ['Actual (dB)', inActual]),
      el('label', { class: 'model4-input-label' }, ['Predicted (dB)', inPred]),
      calcOut
    ]),
    calcDir,
    el('p', { class: 'model4-muted', text: 'Robust Z-score uses the full validation residual distribution: (Residual − median) / (1.4826 × MAD).' })
  ]);

  wrap.appendChild(el('div', { class: 'model4-grid-2' }, [formulaCard, calcCard]));

  // Charts: Counts, Overlap, Positive vs Negative
  const countsChart = buildHorizontalBarsChart(
    'Anomaly counts (validation pixels only)',
    'Evaluated on the 162,234 validation pixels across 5 held-out blocks',
    [
      { label: 'LH anomalies', value: residuals.counts.lh, color: COLORS.slateBlue },
      { label: 'LV anomalies', value: residuals.counts.lv, color: COLORS.gold },
      { label: 'Unique (LH ∪ LV)', value: residuals.counts.unique, color: COLORS.cream }
    ],
    { padL: 130 }
  );

  const overlapChart = createChartCard(
    'LH and LV overlap',
    'LH and LV counts overlap and must not be added',
    null,
    () => {
      const { lhOnly, both, lvOnly } = residuals.overlap;
      const total = lhOnly + both + lvOnly; // 3805
      const sEl = svg('svg', { class: 'model4-svg', viewBox: '0 0 500 185', role: 'img', 'aria-label': 'Overlap between LH and LV anomalies' });

      const x0 = 20;
      const w = 460;
      const y = 30;
      const bh = 32;
      const w1 = (lhOnly / total) * w;
      const w2 = (both / total) * w;
      const w3 = (lvOnly / total) * w;

      const r1 = svg('rect', { x: x0, y, width: w1, height: bh, rx: 5, fill: COLORS.slateBlue, class: 'model4-anim-mark' });
      const r2 = svg('rect', { x: x0 + w1 + 2, y, width: w2 - 2, height: bh, rx: 4, fill: COLORS.cream, class: 'model4-anim-mark' });
      const r3 = svg('rect', { x: x0 + w1 + w2 + 2, y, width: w3 - 2, height: bh, rx: 5, fill: COLORS.gold, class: 'model4-anim-mark' });

      bindTooltip(r1, () => `<strong>LH-only</strong><br>${fmtInt(lhOnly)} px`);
      bindTooltip(r2, () => `<strong>Both LH & LV</strong><br>${fmtInt(both)} px`);
      bindTooltip(r3, () => `<strong>LV-only</strong><br>${fmtInt(lvOnly)} px`);
      sEl.append(r1, r2, r3);

      // Venn illustration below
      const c1 = svg('circle', { cx: 210, cy: 124, r: 36, fill: COLORS.slateBlue, 'fill-opacity': 0.35, stroke: COLORS.slateBlue, 'stroke-width': 1.5 });
      const c2 = svg('circle', { cx: 280, cy: 124, r: 36, fill: COLORS.gold, 'fill-opacity': 0.35, stroke: COLORS.gold, 'stroke-width': 1.5 });
      sEl.append(c1, c2);
      sEl.appendChild(svg('text', { x: 188, y: 128, 'text-anchor': 'middle', fill: COLORS.cream, 'font-size': 11.5, 'font-family': 'ui-monospace, monospace' }, fmtInt(lhOnly)));
      sEl.appendChild(svg('text', { x: 245, y: 128, 'text-anchor': 'middle', fill: COLORS.cream, 'font-size': 12, 'font-weight': 700, 'font-family': 'ui-monospace, monospace' }, fmtInt(both)));
      sEl.appendChild(svg('text', { x: 304, y: 128, 'text-anchor': 'middle', fill: COLORS.cream, 'font-size': 11.5, 'font-family': 'ui-monospace, monospace' }, fmtInt(lvOnly)));
      sEl.appendChild(svg('text', { x: 245, y: 176, 'text-anchor': 'middle', fill: COLORS.muted, 'font-size': 11 }, 'LH-only: 740 · Both: 2,399 · LV-only: 666 · Total unique: 3,805'));

      return sEl;
    }
  );

  // Diverging positive vs negative chart
  const signChart = createChartCard(
    'Positive vs negative anomalies (validation pixels)',
    'Coral = actual higher than predicted; cool blue = actual lower than predicted',
    [
      { key: 'pos', label: 'Positive residual', color: COLORS.coral },
      { key: 'neg', label: 'Negative residual', color: COLORS.coolBlue }
    ],
    (hidden) => {
      const sEl = svg('svg', { class: 'model4-svg', viewBox: '0 0 560 140', role: 'img', 'aria-label': 'Positive vs negative anomalies' });
      const cx = 240;
      const maxArm = 210;
      const scale = 2500;

      sEl.appendChild(svg('line', { x1: cx, y1: 16, x2: cx, y2: 118, stroke: COLORS.border, 'stroke-width': 1.5 }));

      residuals.signs.forEach((row, idx) => {
        const y = 32 + idx * 46;
        sEl.appendChild(svg('text', { x: 24, y: y + 18, fill: COLORS.cream, 'font-size': 13, 'font-weight': 600 }, row.channel));

        if (!hidden.has('neg')) {
          const nw = (row.negative / scale) * maxArm;
          const rNeg = svg('rect', { x: cx - nw, y, width: nw, height: 24, rx: 5, fill: COLORS.coolBlue, class: 'model4-anim-mark' });
          bindTooltip(rNeg, () => `<strong>${row.channel} Negative</strong><br>${fmtInt(row.negative)} pixels`);
          sEl.appendChild(rNeg);
          sEl.appendChild(svg('text', {
            x: cx - nw - 8, y: y + 16, 'text-anchor': 'end', fill: COLORS.coolBlue,
            'font-size': 11.5, 'font-family': 'ui-monospace, monospace'
          }, `-${fmtInt(row.negative)}`));
        }

        if (!hidden.has('pos')) {
          const pw = (row.positive / scale) * maxArm;
          const rPos = svg('rect', { x: cx, y, width: pw, height: 24, rx: 5, fill: COLORS.coral, class: 'model4-anim-mark' });
          bindTooltip(rPos, () => `<strong>${row.channel} Positive</strong><br>${fmtInt(row.positive)} pixels`);
          sEl.appendChild(rPos);
          sEl.appendChild(svg('text', {
            x: cx + pw + 8, y: y + 16, fill: COLORS.coral,
            'font-size': 11.5, 'font-family': 'ui-monospace, monospace'
          }, `+${fmtInt(row.positive)}`));
        }
      });

      return sEl;
    }
  );

  wrap.append(el('div', { class: 'model4-grid-2' }, [countsChart, overlapChart]), signChart);
  return wrap;
}

function renderS8() {
  const { featureImportance, blocks, incidenceAngleGroups, incidenceMean, edgeDistanceZones } = MODEL4_DATA;
  const wrap = el('div', { class: 'model4-slide-body' });

  wrap.appendChild(el('div', { class: 'model4-slide-header' }, [
    el('div', { class: 'model4-slide-header-copy' }, [
      el('span', { class: 'model4-tag-chip', text: 'S8 · Drivers & Geometry' }),
      el('h2', { class: 'model4-h2', text: 'What drives the predictions and where anomalies sit' })
    ]),
    createChannelToggle(() => renderCurrentSlide())
  ]));

  // 1. XGBoost Feature Importance
  const fiSeries = [];
  if (state.channel === 'lh' || state.channel === 'both') {
    fiSeries.push({ key: 'lh', label: 'LH (XGBoost)', color: COLORS.slateBlue, values: featureImportance.map((f) => f.lh) });
  }
  if (state.channel === 'lv' || state.channel === 'both') {
    fiSeries.push({ key: 'lv', label: 'LV (XGBoost)', color: COLORS.gold, values: featureImportance.map((f) => f.lv) });
  }
  const fiChart = buildGroupedBarsChart(
    'XGBoost feature importance',
    'Model importance, not physical causation',
    featureImportance.map((f) => f.feature),
    fiSeries,
    { yMax: 0.82 }
  );

  // 2. Anomaly rate by validation block
  const blockRateRows = blocks.map((b) => {
    let label = `Block (${b.block_row}, ${b.block_col})`;
    let val = b.rate_pct;
    let tip = `<strong>${label}</strong><br>Unique rate: ${b.rate_pct.toFixed(2)}% (${fmtInt(b.unique_anomalies)} / ${fmtInt(b.validation_pixels)} px)<br>LH anomalies: ${fmtInt(b.LH_anomalies)} · LV anomalies: ${fmtInt(b.LV_anomalies)}`;
    if (state.channel === 'lh') {
      val = (b.LH_anomalies / b.validation_pixels) * 100;
      tip = `<strong>${label} (LH)</strong><br>LH rate: ${val.toFixed(2)}% (${fmtInt(b.LH_anomalies)} / ${fmtInt(b.validation_pixels)} px)`;
    } else if (state.channel === 'lv') {
      val = (b.LV_anomalies / b.validation_pixels) * 100;
      tip = `<strong>${label} (LV)</strong><br>LV rate: ${val.toFixed(2)}% (${fmtInt(b.LV_anomalies)} / ${fmtInt(b.validation_pixels)} px)`;
    }
    if (b.unreliable) tip += '<br><em>Tiny 10-pixel block — unreliable rate</em>';
    return {
      label,
      value: Number(val.toFixed(2)),
      color: b.unreliable ? COLORS.coral : COLORS.gold,
      warn: b.unreliable,
      tooltip: tip
    };
  });

  const blockRateChart = buildHorizontalBarsChart(
    `Anomaly rate by validation block (${state.channel === 'both' ? 'Unique' : state.channel.toUpperCase()})`,
    '* Block (3, 1) has only 10 pixels (unreliable)',
    blockRateRows,
    { padL: 115, maxVal: 100, unit: '%', format: (v) => v.toFixed(2) }
  );

  // 3. Incidence-angle groups
  const incChart = buildHorizontalBarsChart(
    'Anomaly rate by incidence-angle group',
    `Mean incidence: anomalous ${incidenceMean.anomalous.toFixed(2)}° vs normal ${incidenceMean.normal.toFixed(2)}°`,
    incidenceAngleGroups.map((g) => ({
      label: g.label,
      value: g.rate_pct,
      color: g.rate_pct >= 3.0 ? COLORS.coral : COLORS.slateBlue,
      tooltip: `<strong>Incidence ${g.label}</strong><br>Rate: ${g.rate_pct.toFixed(2)}% (${fmtInt(g.anomalous)} / ${fmtInt(g.pixels)} px)`
    })),
    { padL: 78, maxVal: 4.5, unit: '%', format: (v) => v.toFixed(2) }
  );

  // 4. Edge distance zones
  const edgeChart = buildHorizontalBarsChart(
    'Anomaly rate by distance from ROI edge',
    'Validation pixels grouped by distance inside the Faustini ROI boundary',
    edgeDistanceZones.map((z) => ({
      label: z.label,
      value: z.rate_pct,
      color: COLORS.gold,
      tooltip: `<strong>Edge distance ${z.label}</strong><br>Rate: ${z.rate_pct.toFixed(2)}% (${fmtInt(z.anomalous)} / ${fmtInt(z.pixels)} px)`
    })),
    { padL: 78, maxVal: 3.6, unit: '%', format: (v) => v.toFixed(2) }
  );

  wrap.append(
    el('div', { class: 'model4-grid-2' }, [fiChart, blockRateChart]),
    el('div', { class: 'model4-grid-2' }, [incChart, edgeChart]),
    el('div', {
      class: 'model4-callout',
      text: 'Incidence angle is not a model input. Anomaly rates rise from about 1.6–1.9% to 3.99% at 20–25°, so geometry may influence the flags.'
    })
  );

  return wrap;
}

function renderS9() {
  const { top20 } = MODEL4_DATA;
  const wrap = el('div', { class: 'model4-slide-body' });

  wrap.appendChild(el('div', { class: 'model4-slide-header' }, [
    el('div', { class: 'model4-slide-header-copy' }, [
      el('span', { class: 'model4-tag-chip', text: 'S9 · Top 20 Anomalies' }),
      el('h2', { class: 'model4-h2', text: 'Strongest anomalies (all 20 flagged in both LH and LV)' })
    ])
  ]));

  // Scatter plot (map_x_m vs map_y_m)
  const scatter = createChartCard(
    'Spatial distribution of top 20 anomalies (metres)',
    'Hover a point to inspect LH/LV residual and robust Z-score; click legend to toggle sign',
    [
      { key: 'pos', label: 'Positive residual', color: COLORS.coral },
      { key: 'neg', label: 'Negative residual', color: COLORS.coolBlue }
    ],
    (hidden) => {
      const w = 520;
      const h = 280;
      const padL = 62;
      const padR = 20;
      const padT = 20;
      const padB = 40;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;

      const xMin = 76000;
      const xMax = 86000;
      const yMin = 10000;
      const yMax = 17000;

      const sx = (mx) => padL + ((mx - xMin) / (xMax - xMin)) * plotW;
      const sy = (my) => padT + plotH - ((my - yMin) / (yMax - yMin)) * plotH;

      const sEl = svg('svg', { class: 'model4-svg', viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': 'Scatter plot of top 20 anomalies in map metres' });

      // Grid
      [76000, 78000, 80000, 82000, 84000, 86000].forEach((tx) => {
        const gx = sx(tx);
        sEl.appendChild(svg('line', { x1: gx, y1: padT, x2: gx, y2: padT + plotH, stroke: COLORS.grid, 'stroke-width': 1 }));
        sEl.appendChild(svg('text', { x: gx, y: h - 18, 'text-anchor': 'middle', fill: COLORS.muted, 'font-size': 10, 'font-family': 'ui-monospace, monospace' }, fmtInt(tx)));
      });
      [10000, 12000, 14000, 16000].forEach((ty) => {
        const gy = sy(ty);
        sEl.appendChild(svg('line', { x1: padL, y1: gy, x2: w - padR, y2: gy, stroke: COLORS.grid, 'stroke-width': 1 }));
        sEl.appendChild(svg('text', { x: padL - 8, y: gy + 4, 'text-anchor': 'end', fill: COLORS.muted, 'font-size': 10, 'font-family': 'ui-monospace, monospace' }, fmtInt(ty)));
      });

      sEl.appendChild(svg('text', { x: padL + plotW / 2, y: h - 3, 'text-anchor': 'middle', fill: COLORS.muted, 'font-size': 10.5 }, 'map_x_m (m)'));

      // Highlight cluster box around ~82,130..82,530 / 16,310..16,450
      const cx1 = sx(81950);
      const cx2 = sx(82700);
      const cy1 = sy(16600);
      const cy2 = sy(16150);
      sEl.appendChild(svg('rect', {
        x: cx1, y: cy1, width: cx2 - cx1, height: cy2 - cy1, rx: 6,
        fill: 'rgba(217, 130, 91, 0.08)', stroke: COLORS.coral, 'stroke-width': 1, 'stroke-dasharray': '3 3'
      }));
      sEl.appendChild(svg('text', { x: cx1 - 6, y: cy1 + 10, 'text-anchor': 'end', fill: COLORS.coral, 'font-size': 10 }, '12-point cluster'));

      top20.forEach((pt) => {
        const isPos = pt.LH_residual >= 0;
        if ((isPos && hidden.has('pos')) || (!isPos && hidden.has('neg'))) return;
        const px = sx(pt.map_x_m);
        const py = sy(pt.map_y_m);
        const isSel = state.highlightedRank === pt.rank;
        const dot = svg('circle', {
          cx: px, cy: py, r: isSel ? 7.5 : 5.5,
          fill: isPos ? COLORS.coral : COLORS.coolBlue,
          stroke: isSel ? COLORS.cream : COLORS.bg,
          'stroke-width': isSel ? 2 : 1.2,
          'fill-opacity': 0.9,
          class: 'model4-anim-mark'
        });
        bindTooltip(dot, () =>
          `<strong>#${pt.rank}</strong> (${fmtInt(pt.map_x_m)} m, ${fmtInt(pt.map_y_m)} m)<br>` +
          `LH: ${pt.LH_residual.toFixed(3)} dB (Z = ${pt.LH_z.toFixed(3)})<br>` +
          `LV: ${pt.LV_residual.toFixed(3)} dB (Z = ${pt.LV_z.toFixed(3)})`
        );
        dot.addEventListener('click', () => {
          state.highlightedRank = state.highlightedRank === pt.rank ? null : pt.rank;
          renderCurrentSlide();
        });
        sEl.appendChild(dot);
      });

      return sEl;
    }
  );

  // Image slot for residual_maps.png with graceful placeholder fallback
  const imgContainer = el('div', { class: 'model4-chart-card' }, [
    el('h3', { class: 'model4-h3', text: 'Residual and robust Z-score maps' }),
    el('p', { class: 'model4-muted', text: 'LH/LV residual and robust Z-score maps (validation pixels only)' })
  ]);

  const frame = el('div', { class: 'model4-img-frame' });
  const placeholder = el('div', { class: 'model4-img-placeholder', hidden: true }, [
    el('span', { class: 'model4-tag-chip model4-tag-chip--muted', text: 'Figure slot · assets/residual_maps.png' }),
    el('p', { class: 'model4-copy', style: 'text-align:center;', text: 'Place your generated figure at assets/residual_maps.png to display the LH/LV residual and robust Z-score map here.' }),
    el('p', { class: 'model4-muted', text: 'Caption: LH/LV residual and robust Z-score maps (validation pixels only)' })
  ]);

  const mapImg = el('img', {
    src: '../assets/residual_maps.png',
    alt: 'LH/LV residual and robust Z-score maps (validation pixels only)',
    onError: () => {
      frame.hidden = true;
      placeholder.hidden = false;
    }
  });
  frame.appendChild(mapImg);
  imgContainer.append(frame, placeholder);

  wrap.appendChild(el('div', { class: 'model4-grid-2' }, [scatter, imgContainer]));

  // Sortable Top 20 Table
  const cols = [
    { key: 'rank', label: '#' },
    { key: 'map_x_m', label: 'map_x_m (m)' },
    { key: 'map_y_m', label: 'map_y_m (m)' },
    { key: 'LH_residual', label: 'LH residual (dB)' },
    { key: 'LH_z', label: 'LH Z' },
    { key: 'LV_residual', label: 'LV residual (dB)' },
    { key: 'LV_z', label: 'LV Z' }
  ];

  const sorted = [...top20].sort((a, b) => {
    const k = state.top20Sort.key;
    const mul = state.top20Sort.dir === 'asc' ? 1 : -1;
    return (a[k] - b[k]) * mul;
  });

  const thead = el('thead', {}, el('tr', {}, cols.map((c) => {
    const isSorted = state.top20Sort.key === c.key;
    const arrow = isSorted ? (state.top20Sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
    return el('th', {}, el('button', {
      type: 'button',
      class: `model4-sort-btn ${isSorted ? 'is-sorted' : ''}`,
      text: `${c.label}${arrow}`,
      onClick: () => {
        if (state.top20Sort.key === c.key) {
          state.top20Sort.dir = state.top20Sort.dir === 'asc' ? 'desc' : 'asc';
        } else {
          state.top20Sort.key = c.key;
          state.top20Sort.dir = c.key === 'rank' ? 'asc' : 'desc';
        }
        renderCurrentSlide();
      }
    }));
  })));

  const tbody = el('tbody', {}, sorted.map((r) => el('tr', {
    class: state.highlightedRank === r.rank ? 'is-highlight-row' : '',
    style: 'cursor:pointer;',
    onMouseenter: () => { state.highlightedRank = r.rank; },
    onClick: () => {
      state.highlightedRank = state.highlightedRank === r.rank ? null : r.rank;
      renderCurrentSlide();
    }
  }, [
    el('td', { class: 'model4-mono', text: String(r.rank) }),
    el('td', { class: 'model4-mono', text: fmtInt(r.map_x_m) }),
    el('td', { class: 'model4-mono', text: fmtInt(r.map_y_m) }),
    el('td', { class: 'model4-mono', style: `color:${r.LH_residual >= 0 ? COLORS.coral : COLORS.coolBlue};`, text: r.LH_residual.toFixed(3) }),
    el('td', { class: 'model4-mono', text: r.LH_z.toFixed(3) }),
    el('td', { class: 'model4-mono', style: `color:${r.LV_residual >= 0 ? COLORS.coral : COLORS.coolBlue};`, text: r.LV_residual.toFixed(3) }),
    el('td', { class: 'model4-mono', text: r.LV_z.toFixed(3) })
  ])));

  wrap.appendChild(el('div', { class: 'model4-table-wrap' }, [
    el('table', { class: 'model4-table' }, [thead, tbody])
  ]));

  wrap.appendChild(el('div', {
    class: 'model4-callout model4-callout--warn',
    text: '12 of the top 20 lie in one small cluster. Check for data or geometry artefacts before treating them as candidates.'
  }));

  return wrap;
}

function renderS10() {
  const { outputFiles, geoTiffBands, limitations, meta } = MODEL4_DATA;
  const wrap = el('div', { class: 'model4-slide-body' });

  wrap.appendChild(el('div', { class: 'model4-slide-header' }, [
    el('div', { class: 'model4-slide-header-copy' }, [
      el('span', { class: 'model4-tag-chip', text: 'S10 · Outputs & Limitations' }),
      el('h2', { class: 'model4-h2', text: 'Outputs, Random Forest vs XGBoost comparison, and limitations' })
    ])
  ]));

  // File Explorer Tree + GeoTIFF Band Card
  const treeList = el('ul', { class: 'model4-tree-list' });
  const fileDesc = el('div', { class: 'model4-pipe-popover' });

  function syncTree() {
    treeList.innerHTML = '';
    outputFiles.forEach((f) => {
      const isAct = f.name === state.selectedFile;
      treeList.appendChild(el('li', {}, el('button', {
        type: 'button',
        class: `model4-tree-btn ${isAct ? 'is-active' : ''}`,
        onClick: () => { state.selectedFile = f.name; syncTree(); }
      }, [
        el('span', { text: `📄 ${f.name}` }),
        el('span', { class: 'model4-file-kind', text: f.kind })
      ])));
    });
    const cur = outputFiles.find((f) => f.name === state.selectedFile) || outputFiles[0];
    fileDesc.innerHTML = '';
    fileDesc.append(
      el('span', { class: 'model4-tag-chip', text: `model4_faustini/${cur.name}` }),
      el('p', { class: 'model4-copy', text: cur.desc })
    );
  }
  syncTree();

  const explorerCard = el('div', { class: 'model4-inset' }, [
    el('h3', { class: 'model4-h3', text: 'model4_faustini/ (13 output files)' }),
    el('p', { class: 'model4-muted', text: 'Click any file to inspect its role.' }),
    treeList,
    fileDesc
  ]);

  const geoCard = el('div', { class: 'model4-inset' }, [
    el('h3', { class: 'model4-h3', text: 'GeoTIFF band layout (6 float32 bands)' }),
    el('p', { class: 'model4-muted', text: 'faustini_radar_residual_anomaly_maps.tif · nodata = -9999 · filled only for validation pixels' }),
    el('div', { class: 'model4-table-wrap' }, [
      el('table', { class: 'model4-table' }, [
        el('thead', {}, el('tr', {}, [el('th', { text: 'Band' }), el('th', { text: 'Layer' })])),
        el('tbody', {}, geoTiffBands.map((b) => el('tr', {}, [
          el('td', { class: 'model4-mono', text: `Band ${b.band}` }),
          el('td', { text: b.name })
        ])))
      ])
    ]),
    el('h3', { class: 'model4-h3', style: 'margin-top:8px;', text: 'Key limitations' }),
    el('ul', { style: 'margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:0.84rem;color:#B8C2D3;' },
      limitations.map((lim) => el('li', { text: lim }))
    )
  ]);

  wrap.appendChild(el('div', { class: 'model4-grid-2' }, [explorerCard, geoCard]));

  // RF vs XGBoost comparison summary table
  const compTable = el('div', { class: 'model4-inset' }, [
    el('h3', { class: 'model4-h3', text: 'Random Forest vs XGBoost comparison summary' }),
    el('div', { class: 'model4-table-wrap' }, [
      el('table', { class: 'model4-table' }, [
        el('thead', {}, el('tr', {}, [
          el('th', { text: 'Algorithm' }),
          el('th', { text: 'Method' }),
          el('th', { text: 'LH (MAE / RMSE / R²)' }),
          el('th', { text: 'LV (MAE / RMSE / R²)' }),
          el('th', { text: 'Train time' }),
          el('th', { text: 'File size' })
        ])),
        el('tbody', {}, [
          el('tr', {}, [
            el('td', { text: 'Random Forest' }),
            el('td', { text: 'Ensemble of decision trees (separate LH & LV)' }),
            el('td', { class: 'model4-mono', text: '1.9430 / 2.6778 / 0.3255' }),
            el('td', { class: 'model4-mono', text: '1.8507 / 2.5715 / 0.3626' }),
            el('td', { class: 'model4-mono', text: 'LH ~35.03 s · LV ~35.40 s' }),
            el('td', { class: 'model4-mono', text: 'LH 96.76 MB · LV 97.19 MB' })
          ]),
          el('tr', { class: 'is-highlight-row' }, [
            el('td', { style: 'color:#C2A25F;font-weight:600;', text: 'XGBoost (Selected)' }),
            el('td', { text: 'Sequential gradient-boosted trees (separate LH & LV)' }),
            el('td', { class: 'model4-mono', text: '1.9150 / 2.6490 / 0.3399' }),
            el('td', { class: 'model4-mono', text: '1.8274 / 2.5493 / 0.3735' }),
            el('td', { class: 'model4-mono', text: 'LH ~2.23 s · LV ~2.06 s' }),
            el('td', { class: 'model4-mono', text: 'LH 3.69 MB · LV 3.63 MB' })
          ])
        ])
      ])
    ]),
    el('p', {
      class: 'model4-copy',
      text: 'Comparison conclusion: XGBoost performs slightly better than Random Forest on both LH and LV, with lower MAE and RMSE and higher R². It also has shorter training time and substantially smaller model files. XGBoost is selected as the better-performing model for both radar channels.'
    }),
    el('p', {
      class: 'model4-muted',
      text: 'Both algorithms were trained and compared within Model 4. XGBoost performed slightly better; Random Forest was retained as the comparison baseline.'
    })
  ]);

  wrap.appendChild(compTable);

  wrap.appendChild(el('div', {
    class: 'model4-callout',
    text: `Model 4 helps prioritise locations for further investigation. It does not confirm lunar water ice. ${meta.closingDisclaimer}`
  }));

  return wrap;
}

const RENDERERS = [
  renderS0,
  renderS1,
  renderS2,
  renderS3,
  renderS4,
  renderS5,
  renderS6,
  renderS7,
  renderS8,
  renderS9,
  renderS10
];

/* --------------------------------------------------------------------------
   Navigation, Stepper, Notes Drawer, Hash Sync & Keyboard Controls
   -------------------------------------------------------------------------- */
function renderStepper() {
  els.stepper.innerHTML = '';
  MODEL4_DATA.slides.forEach((s, idx) => {
    const isAct = idx === state.slideIndex;
    const isDone = idx < state.slideIndex;
    const li = el('li', { class: `model4-stepper-item ${isDone ? 'is-completed' : ''}` });
    const btn = el('button', {
      type: 'button',
      class: `model4-step-pill ${isAct ? 'is-active' : ''} ${isDone ? 'is-completed' : ''}`,
      'aria-current': isAct ? 'step' : null,
      onClick: () => goToSlide(idx)
    }, [
      el('span', { class: 'model4-step-dot', 'aria-hidden': 'true' }),
      el('span', { text: s.code }),
      el('span', { style: 'opacity:0.85;', text: s.label })
    ]);
    li.appendChild(btn);
    els.stepper.appendChild(li);
  });
}

function renderNotesList() {
  els.notesList.innerHTML = '';
  MODEL4_DATA.slides.forEach((s, idx) => {
    const isAct = idx === state.slideIndex;
    els.notesList.appendChild(el('button', {
      type: 'button',
      class: `model4-note-card ${isAct ? 'is-active' : ''}`,
      onClick: () => {
        goToSlide(idx);
        toggleNotes(false);
      }
    }, [
      el('span', { class: 'model4-tag-chip', text: `${s.code} · ${s.label}` }),
      el('strong', { style: 'color:#EDE6D3;font-size:0.9rem;', text: s.title }),
      el('p', { class: 'model4-muted', style: 'color:#B8C2D3;', text: s.notes })
    ]));
  });
}

function renderCurrentSlide() {
  stopPipelinePlayback();
  hideTooltip();

  const total = MODEL4_DATA.slides.length;
  const slide = MODEL4_DATA.slides[state.slideIndex];

  els.counter.textContent = `${state.slideIndex + 1} / ${total}`;
  els.kicker.textContent = `${slide.code} · ${slide.label}`;
  els.prev.disabled = state.slideIndex === 0;
  els.next.disabled = state.slideIndex === total - 1;

  const pct = ((state.slideIndex + 1) / total) * 100;
  els.progressFill.style.width = `${pct.toFixed(2)}%`;
  els.progressBar.setAttribute('aria-valuenow', String(state.slideIndex + 1));

  els.slideBody.innerHTML = '';
  const content = RENDERERS[state.slideIndex]();
  content.classList.add('model4-slide-enter');
  els.slideBody.appendChild(content);

  renderStepper();
  renderNotesList();

  const activePill = els.stepper.querySelector('.model4-step-pill.is-active');
  if (activePill && activePill.scrollIntoView) {
    activePill.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }
}

function goToSlide(idx, updateHash = true) {
  const clamped = Math.max(0, Math.min(MODEL4_DATA.slides.length - 1, idx));
  state.slideIndex = clamped;
  if (updateHash) {
    const targetHash = `#s${clamped}`;
    if (window.location.hash !== targetHash) {
      history.replaceState(null, '', targetHash);
    }
  }
  renderCurrentSlide();
}

function parseHashIndex() {
  const m = window.location.hash.match(/^#s(\d+)$/i);
  if (!m) return 0;
  const idx = Number(m[1]);
  return Number.isInteger(idx) && idx >= 0 && idx < MODEL4_DATA.slides.length ? idx : 0;
}

function toggleNotes(forceState) {
  state.notesOpen = typeof forceState === 'boolean' ? forceState : !state.notesOpen;
  els.notesDrawer.hidden = !state.notesOpen;
  els.notesBackdrop.hidden = !state.notesOpen;
  els.notesBtn.classList.toggle('is-active', state.notesOpen);
  els.notesBtn.setAttribute('aria-expanded', String(state.notesOpen));
  if (state.notesOpen) els.notesClose.focus();
  else els.notesBtn.focus();
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  } else if (document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
}

function syncFullscreenBtn() {
  const isFs = Boolean(document.fullscreenElement);
  els.fsBtn.classList.toggle('is-active', isFs);
  els.fsBtn.setAttribute('aria-pressed', String(isFs));
  els.fsBtn.textContent = isFs ? 'Exit full screen' : 'Full screen';
}

function bindEvents() {
  els.prev.addEventListener('click', () => goToSlide(state.slideIndex - 1));
  els.next.addEventListener('click', () => goToSlide(state.slideIndex + 1));
  els.notesBtn.addEventListener('click', () => toggleNotes());
  els.notesClose.addEventListener('click', () => toggleNotes(false));
  els.notesBackdrop.addEventListener('click', () => toggleNotes(false));
  els.fsBtn.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', syncFullscreenBtn);

  window.addEventListener('hashchange', () => {
    const idx = parseHashIndex();
    if (idx !== state.slideIndex) goToSlide(idx, false);
  });

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target;
    if (
      target instanceof HTMLElement &&
      (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
    ) {
      return;
    }

    const drawer = document.getElementById('df-nav-drawer');
    const presenter = document.getElementById('df-presenter-overlay');
    if ((drawer && !drawer.hidden) || (presenter && !presenter.hidden)) return;

    if (e.key === 'Escape' && state.notesOpen) {
      e.preventDefault();
      toggleNotes(false);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goToSlide(state.slideIndex + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goToSlide(state.slideIndex - 1);
    } else if (e.key === 'n' || e.key === 'N') {
      e.preventDefault();
      toggleNotes();
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      toggleFullscreen();
    }
  });
}

function init() {
  initNav('nav', 'disclaimer', 'model4');

  els.counter = document.getElementById('model4-counter');
  els.kicker = document.getElementById('model4-kicker');
  els.prev = document.getElementById('model4-prev');
  els.next = document.getElementById('model4-next');
  els.notesBtn = document.getElementById('model4-notes-btn');
  els.fsBtn = document.getElementById('model4-fs-btn');
  els.stepper = document.getElementById('model4-stepper');
  els.slideBody = document.getElementById('model4-slide-body');
  els.progressBar = document.getElementById('model4-progress-bar');
  els.progressFill = document.getElementById('model4-progress-fill');
  els.notesBackdrop = document.getElementById('model4-notes-backdrop');
  els.notesDrawer = document.getElementById('model4-notes-drawer');
  els.notesClose = document.getElementById('model4-notes-close');
  els.notesList = document.getElementById('model4-notes-list');
  els.tooltip = document.getElementById('model4-tooltip');

  state.slideIndex = parseHashIndex();
  bindEvents();
  renderCurrentSlide();
}

init();
