/**
 * Shared navigation, disclaimer, footer, path resolution, and presenter mode
 * for the Chandrayaan-2 DFSAR South Pole web application.
 */

import { rootUrl } from './paths.js';

const DISCLAIMER_TEXT =
  'No confirmed ice was found. Every value is a radar proxy; indices are rankings, not probabilities.';

const STYLES_ID = 'df-nav-styles';

let registryPromise = null;
let registryCache = null;
let navListenersController = null;
let presenterState = {
  initialized: false,
  active: false,
  largeType: false,
  currentPageId: null,
  previousFocus: null
};

/**
 * Resolve a project-relative path (e.g. "pages/preprocessing.html") from any page depth.
 * @param {string} targetPath
 * @returns {string}
 */
export function resolvePath(targetPath) {
  if (!targetPath) return '';
  if (
    /^(?:https?:)?\/\//i.test(targetPath) ||
    targetPath.startsWith('#') ||
    targetPath.startsWith('mailto:') ||
    targetPath.startsWith('/')
  ) {
    return targetPath;
  }

  const cleanTarget = targetPath.replace(/^\.\//, '');
  return rootUrl(cleanTarget);
}

/**
 * Resolve a DOM container from either an element ID string or an HTMLElement.
 * @param {string|HTMLElement} containerOrId
 * @returns {HTMLElement|null}
 */
function getContainer(containerOrId) {
  if (!containerOrId) return null;
  if (typeof containerOrId === 'string') {
    return document.getElementById(containerOrId);
  }
  return containerOrId instanceof HTMLElement ? containerOrId : null;
}

/**
 * Infer current page ID from window.location when not explicitly provided.
 * @param {object|null} registry
 * @returns {string}
 */
function inferCurrentPageId(registry) {
  if (typeof window === 'undefined') return '';
  const pathname = window.location.pathname.toLowerCase();
  if (pathname.endsWith('/') || pathname.endsWith('/index.html')) {
    return 'home';
  }
  if (registry) {
    const allItems = [
      ...(Array.isArray(registry.nav) ? registry.nav : []),
      ...(Array.isArray(registry.models)
        ? registry.models.map((m) => ({ id: m.id, href: m.page }))
        : [])
    ];
    for (const item of allItems) {
      if (!item.href) continue;
      const file = item.href.split('/').pop().toLowerCase();
      if (file && pathname.endsWith(`/${file}`)) {
        return item.id;
      }
    }
  }
  return '';
}

/**
 * Inject self-hosted font faces and component styles once into document.head.
 */
function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLES_ID)) {
    return;
  }

  const fontUrl = (name) => rootUrl(`assets/fonts/${name}`);

  const style = document.createElement('style');
  style.id = STYLES_ID;
  style.textContent = `
@font-face {
  font-family: 'Source Serif 4';
  src: url('${fontUrl('source-serif-4-400.woff2')}') format('woff2');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'Source Serif 4';
  src: url('${fontUrl('source-serif-4-600.woff2')}') format('woff2');
  font-weight: 600;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'Inter';
  src: url('${fontUrl('inter-400.woff2')}') format('woff2');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'Inter';
  src: url('${fontUrl('inter-500.woff2')}') format('woff2');
  font-weight: 500;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'Inter';
  src: url('${fontUrl('inter-600.woff2')}') format('woff2');
  font-weight: 600;
  font-style: normal;
  font-display: swap;
}

:root {
  --df-bg: #0c1422;
  --df-surface: #121c2c;
  --df-surface-hover: #182438;
  --df-border: #55677d;
  --df-hairline: rgba(85, 103, 125, 0.35);
  --df-tertiary: #8d98a5;
  --df-silver: #b9bec4;
  --df-moon: #ece8de;
  --df-ice: #d3dfe3;
  --df-gold: #b79c62;
  --df-gold-hover: #cdb27a;
  --df-clay: #b8786a;
  --df-serif: 'Source Serif 4', Georgia, serif;
  --df-sans: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}

.df-nav-shell {
  background-color: var(--df-surface);
  border-bottom: 1px solid var(--df-border);
  color: var(--df-moon);
  font-family: var(--df-sans);
  min-height: 58px;
  position: relative;
  z-index: 40;
}

.df-nav-shell *,
.df-disclaimer-banner *,
.df-site-footer *,
.df-presenter-overlay * {
  box-sizing: border-box;
}

.df-nav-inner {
  align-items: center;
  display: flex;
  gap: 16px;
  justify-content: space-between;
  margin: 0 auto;
  max-width: 1360px;
  min-height: 58px;
  padding: 8px 16px;
}

.df-nav-brand {
  align-items: center;
  color: var(--df-moon);
  display: inline-flex;
  flex-shrink: 0;
  font-family: var(--df-serif);
  font-size: 1.125rem;
  font-weight: 600;
  gap: 10px;
  letter-spacing: 0.01em;
  line-height: 1.2;
  padding: 6px 4px;
  text-decoration: none;
  white-space: nowrap;
}

.df-nav-brand:hover {
  color: var(--df-ice);
}

.df-nav-brand-mark {
  flex-shrink: 0;
  height: 20px;
  width: 20px;
}

.df-nav-desktop {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 2px 4px;
  justify-content: flex-end;
}

.df-nav-list {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 2px 4px;
  list-style: none;
  margin: 0;
  padding: 0;
}

.df-nav-list li {
  margin: 0;
}

.df-nav-link {
  border-bottom: 2px solid transparent;
  color: var(--df-silver);
  display: inline-flex;
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.3;
  padding: 8px 10px 6px;
  text-decoration: none;
  transition: color 0.15s ease, border-color 0.15s ease;
  white-space: nowrap;
}

.df-nav-link:hover {
  color: var(--df-moon);
}

.df-nav-link.is-active {
  border-bottom-color: var(--df-gold);
  color: var(--df-ice);
}

.df-nav-models-wrap {
  position: relative;
}

.df-nav-models-btn {
  align-items: center;
  background: transparent;
  border: 1px solid var(--df-border);
  border-bottom-width: 2px;
  border-radius: 4px;
  color: var(--df-silver);
  cursor: pointer;
  display: inline-flex;
  font-family: var(--df-sans);
  font-size: 0.875rem;
  font-weight: 500;
  gap: 6px;
  line-height: 1.3;
  padding: 6px 10px;
  white-space: nowrap;
}

.df-nav-models-btn:hover {
  border-color: var(--df-silver);
  color: var(--df-moon);
}

.df-nav-models-btn.is-active {
  border-bottom-color: var(--df-gold);
  color: var(--df-ice);
}

.df-nav-models-menu {
  background-color: var(--df-surface);
  border: 1px solid var(--df-border);
  border-radius: 6px;
  list-style: none;
  margin: 6px 0 0;
  min-width: 250px;
  padding: 6px;
  position: absolute;
  right: 0;
  top: 100%;
  z-index: 60;
}

.df-nav-models-menu[hidden] {
  display: none;
}

.df-nav-model-link,
.df-nav-model-disabled {
  align-items: center;
  border-radius: 4px;
  display: flex;
  gap: 10px;
  justify-content: space-between;
  padding: 8px 10px;
  text-decoration: none;
  width: 100%;
}

.df-nav-model-link {
  color: var(--df-moon);
}

.df-nav-model-link:hover {
  background-color: var(--df-bg);
  color: var(--df-ice);
}

.df-nav-model-link.is-active {
  border-left: 2px solid var(--df-gold);
  color: var(--df-ice);
}

.df-nav-model-disabled {
  color: var(--df-silver);
  cursor: default;
}

.df-nav-model-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.df-nav-model-title {
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.25;
}

.df-nav-model-sub {
  color: var(--df-tertiary);
  font-size: 0.875rem;
  line-height: 1.3;
}

.df-badge-soon {
  border: 1px solid var(--df-border);
  border-radius: 3px;
  color: var(--df-silver);
  flex-shrink: 0;
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.2;
  padding: 2px 8px;
  white-space: nowrap;
}

.df-nav-hamburger {
  align-items: center;
  background: transparent;
  border: 1px solid var(--df-border);
  border-radius: 4px;
  color: var(--df-moon);
  cursor: pointer;
  display: none;
  height: 38px;
  justify-content: center;
  padding: 0;
  width: 38px;
}

.df-nav-hamburger:hover {
  border-color: var(--df-ice);
}

.df-nav-backdrop {
  background-color: rgba(12, 20, 34, 0.84);
  inset: 0;
  position: fixed;
  z-index: 90;
}

.df-nav-backdrop[hidden] {
  display: none;
}

.df-nav-drawer {
  background-color: var(--df-surface);
  border-left: 1px solid var(--df-border);
  bottom: 0;
  color: var(--df-moon);
  display: flex;
  flex-direction: column;
  max-width: 320px;
  overflow-y: auto;
  padding: 16px;
  position: fixed;
  right: 0;
  top: 0;
  transform: translateX(100%);
  transition: transform 0.2s ease;
  width: 86vw;
  z-index: 100;
}

.df-nav-drawer.is-open {
  transform: translateX(0);
}

.df-nav-drawer[hidden] {
  display: none;
}

.df-nav-drawer-head {
  align-items: center;
  border-bottom: 1px solid var(--df-border);
  display: flex;
  justify-content: space-between;
  margin-bottom: 12px;
  padding-bottom: 12px;
}

.df-nav-drawer-title {
  color: var(--df-moon);
  font-family: var(--df-serif);
  font-size: 1rem;
  font-weight: 600;
  margin: 0;
}

.df-nav-close {
  align-items: center;
  background: transparent;
  border: 1px solid var(--df-border);
  border-radius: 4px;
  color: var(--df-moon);
  cursor: pointer;
  display: inline-flex;
  height: 34px;
  justify-content: center;
  padding: 0;
  width: 34px;
}

.df-nav-drawer-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  list-style: none;
  margin: 0 0 16px;
  padding: 0;
}

.df-nav-drawer-link {
  border-left: 2px solid transparent;
  border-radius: 4px;
  color: var(--df-silver);
  display: block;
  font-size: 0.9375rem;
  font-weight: 500;
  padding: 9px 10px;
  text-decoration: none;
}

.df-nav-drawer-link:hover {
  background-color: var(--df-bg);
  color: var(--df-moon);
}

.df-nav-drawer-link.is-active {
  background-color: var(--df-bg);
  border-left-color: var(--df-gold);
  color: var(--df-ice);
}

.df-nav-drawer-section-label {
  border-top: 1px solid var(--df-border);
  color: var(--df-silver);
  font-size: 0.8125rem;
  font-weight: 600;
  margin: 4px 0 8px;
  padding-top: 12px;
}

.df-nav-loading,
.df-nav-error {
  color: var(--df-silver);
  font-size: 0.875rem;
  line-height: 1.4;
}

.df-nav-error {
  color: var(--df-gold);
}

.df-disclaimer-banner {
  background-color: var(--df-bg);
  border-bottom: 1px solid var(--df-border);
  color: var(--df-moon);
  font-family: var(--df-sans);
  min-height: 38px;
  padding: 8px 16px;
}

.df-disclaimer-inner {
  align-items: center;
  border-left: 3px solid var(--df-gold);
  display: flex;
  margin: 0 auto;
  max-width: 1360px;
  padding-left: 12px;
}

.df-disclaimer-text {
  color: var(--df-moon);
  font-size: 0.875rem;
  line-height: 1.45;
  margin: 0;
  max-width: 78ch;
}

.df-site-footer {
  background-color: var(--df-surface);
  border-top: 1px solid var(--df-border);
  color: var(--df-silver);
  font-family: var(--df-sans);
  padding: 24px 16px;
}

.df-footer-inner {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0 auto;
  max-width: 1360px;
}

.df-footer-disclaimer {
  border-left: 2px solid var(--df-gold);
  color: var(--df-moon);
  font-size: 0.875rem;
  line-height: 1.5;
  margin: 0;
  max-width: 76ch;
  padding-left: 10px;
}

.df-footer-credit {
  color: var(--df-silver);
  font-size: 0.8125rem;
  line-height: 1.5;
  margin: 0;
  max-width: 76ch;
}

.df-footer-meta {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 12px 20px;
}

.df-footer-link {
  border-bottom: 1px solid var(--df-hairline);
  color: var(--df-ice);
  font-size: 0.875rem;
  font-weight: 500;
  padding-bottom: 2px;
  text-decoration: none;
}

.df-footer-link:hover {
  border-bottom-color: var(--df-gold);
  color: var(--df-moon);
}

.df-footer-hint {
  color: var(--df-tertiary);
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
  margin: 0;
}

.df-kbd {
  border: 1px solid var(--df-border);
  border-radius: 3px;
  color: var(--df-moon);
  display: inline-block;
  font-family: var(--df-sans);
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
  padding: 1px 6px;
}

.df-presenter-overlay {
  background-color: rgba(12, 20, 34, 0.9);
  inset: 0;
  overflow-y: auto;
  padding: 24px 16px;
  position: fixed;
  z-index: 120;
}

.df-presenter-overlay[hidden] {
  display: none;
}

.df-presenter-panel {
  background-color: var(--df-surface);
  border: 1px solid var(--df-gold);
  border-radius: 8px;
  color: var(--df-moon);
  font-family: var(--df-sans);
  margin: 24px auto;
  max-width: 720px;
  padding: 24px;
}

.df-presenter-head {
  align-items: flex-start;
  border-bottom: 1px solid var(--df-border);
  display: flex;
  gap: 16px;
  justify-content: space-between;
  margin-bottom: 16px;
  padding-bottom: 14px;
}

.df-presenter-title {
  color: var(--df-moon);
  font-family: var(--df-serif);
  font-size: 1.375rem;
  font-weight: 600;
  line-height: 1.25;
  margin: 0 0 4px;
}

.df-presenter-sub {
  color: var(--df-silver);
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
  margin: 0;
}

.df-presenter-note {
  background-color: var(--df-bg);
  border-left: 3px solid var(--df-gold);
  color: var(--df-moon);
  font-size: 0.9375rem;
  line-height: 1.5;
  margin: 0 0 18px;
  max-width: 76ch;
  padding: 10px 14px;
}

.df-presenter-controls {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 18px;
}

.df-presenter-btn {
  background-color: var(--df-bg);
  border: 1px solid var(--df-border);
  border-radius: 4px;
  color: var(--df-moon);
  cursor: pointer;
  font-family: var(--df-sans);
  font-size: 0.875rem;
  font-weight: 500;
  padding: 7px 12px;
}

.df-presenter-btn:hover {
  border-color: var(--df-ice);
}

.df-presenter-btn[aria-pressed="true"] {
  border-color: var(--df-gold);
  color: var(--df-ice);
}

.df-presenter-grid {
  display: grid;
  gap: 8px;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  list-style: none;
  margin: 0;
  padding: 0;
}

.df-presenter-jump {
  background-color: var(--df-bg);
  border: 1px solid var(--df-border);
  border-radius: 4px;
  color: var(--df-silver);
  display: flex;
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
  gap: 8px;
  padding: 9px 11px;
  text-decoration: none;
}

.df-presenter-jump:hover {
  border-color: var(--df-ice);
  color: var(--df-moon);
}

.df-presenter-jump.is-active {
  border-color: var(--df-gold);
  color: var(--df-ice);
}

.df-presenter-key {
  color: var(--df-gold);
  font-weight: 600;
}

.df-nav-shell a:focus-visible,
.df-nav-shell button:focus-visible,
.df-nav-drawer a:focus-visible,
.df-nav-drawer button:focus-visible,
.df-site-footer a:focus-visible,
.df-presenter-overlay a:focus-visible,
.df-presenter-overlay button:focus-visible {
  outline: 2px solid var(--df-gold);
  outline-offset: 2px;
}

body.df-presenter-large-type {
  font-size: 112.5%;
}

@media (max-width: 759px) {
  .df-nav-desktop {
    display: none;
  }

  .df-nav-hamburger {
    display: inline-flex;
  }
}
`;
  document.head.appendChild(style);
}

/**
 * Fetch and cache models.registry.json.
 * @returns {Promise<{models: Array, nav: Array}>}
 */
export async function loadRegistry() {
  if (registryCache) {
    return registryCache;
  }
  if (!registryPromise) {
    const url = rootUrl('models.registry.json');
    registryPromise = fetch(url, { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Could not load navigation registry (status ${res.status}).`);
        }
        return res.json();
      })
      .then((data) => {
        registryCache = {
          models: Array.isArray(data?.models) ? data.models : [],
          nav: Array.isArray(data?.nav) ? data.nav : []
        };
        return registryCache;
      })
      .catch((err) => {
        registryPromise = null;
        throw err;
      });
  }
  return registryPromise;
}

/**
 * Create an inline monochrome SVG element safely.
 * @param {string} viewBox
 * @param {string} pathMarkup
 * @param {string} className
 * @returns {SVGSVGElement}
 */
function createSvgIcon(viewBox, pathMarkup, className = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (className) svg.setAttribute('class', className);
  svg.innerHTML = pathMarkup;
  return svg;
}

/**
 * Build a model entry element for dropdowns or mobile drawer.
 * @param {object} model
 * @param {string} activeId
 * @param {Function} onNavigate
 * @returns {HTMLLIElement}
 */
function buildModelListItem(model, activeId, onNavigate) {
  const li = document.createElement('li');
  const isReady = model.status === 'ready' && Boolean(model.page);
  const label = model.navLabel || model.name || model.id;
  const subtitle = model.subtitle || '';

  if (isReady) {
    const a = document.createElement('a');
    a.className = 'df-nav-model-link';
    a.href = resolvePath(model.page);
    if (model.id === activeId) {
      a.classList.add('is-active');
      a.setAttribute('aria-current', 'page');
    }

    const meta = document.createElement('span');
    meta.className = 'df-nav-model-meta';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'df-nav-model-title';
    titleSpan.textContent = label;
    meta.appendChild(titleSpan);

    if (subtitle) {
      const subSpan = document.createElement('span');
      subSpan.className = 'df-nav-model-sub';
      subSpan.textContent = subtitle;
      meta.appendChild(subSpan);
    }

    a.appendChild(meta);
    if (typeof onNavigate === 'function') {
      a.addEventListener('click', onNavigate);
    }
    li.appendChild(a);
  } else {
    const item = document.createElement('span');
    item.className = 'df-nav-model-disabled';
    item.setAttribute('aria-disabled', 'true');

    const meta = document.createElement('span');
    meta.className = 'df-nav-model-meta';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'df-nav-model-title';
    titleSpan.textContent = label;
    meta.appendChild(titleSpan);

    const badge = document.createElement('span');
    badge.className = 'df-badge-soon';
    badge.textContent = 'coming soon';

    item.append(meta, badge);
    li.appendChild(item);
  }

  return li;
}

/**
 * Render the responsive navigation bar into the target container.
 * @param {string|HTMLElement} containerId
 * @param {string} [currentPageId]
 * @returns {Promise<void>}
 */
export async function renderNav(containerId, currentPageId) {
  ensureStyles();
  const container = getContainer(containerId);
  if (!container) return;

  presenterState.currentPageId = currentPageId || presenterState.currentPageId;

  container.classList.add('df-nav-shell');
  container.innerHTML = '';

  const navEl = document.createElement('nav');
  navEl.className = 'df-nav-inner';
  navEl.setAttribute('aria-label', 'Primary navigation');

  const brand = document.createElement('a');
  brand.className = 'df-nav-brand';
  brand.href = resolvePath('index.html');
  brand.appendChild(
    createSvgIcon(
      '0 0 24 24',
      '<circle cx="12" cy="12" r="9" fill="none" stroke="#55677d" stroke-width="1.5"/>' +
        '<path d="M12 3a9 9 0 0 0 0 18 7 7 0 0 1 0-18z" fill="#b79c62"/>' +
        '<circle cx="12" cy="18.2" r="1.4" fill="#d3dfe3"/>',
      'df-nav-brand-mark'
    )
  );
  const brandText = document.createElement('span');
  brandText.textContent = 'DFSAR South Pole';
  brand.appendChild(brandText);
  navEl.appendChild(brand);

  const loadingMsg = document.createElement('span');
  loadingMsg.className = 'df-nav-loading';
  loadingMsg.textContent = 'Loading navigation...';
  navEl.appendChild(loadingMsg);
  container.appendChild(navEl);

  let registry;
  try {
    registry = await loadRegistry();
  } catch (err) {
    loadingMsg.remove();
    const errMsg = document.createElement('span');
    errMsg.className = 'df-nav-error';
    errMsg.setAttribute('role', 'status');
    errMsg.textContent = err?.message || 'Navigation could not be loaded.';
    navEl.appendChild(errMsg);
    return;
  }

  loadingMsg.remove();

  const activeId = currentPageId || inferCurrentPageId(registry);
  presenterState.currentPageId = activeId;

  if (navListenersController) {
    navListenersController.abort();
  }
  navListenersController = new AbortController();
  const { signal } = navListenersController;

  const desktopWrap = document.createElement('div');
  desktopWrap.className = 'df-nav-desktop';

  const navList = document.createElement('ul');
  navList.className = 'df-nav-list';

  for (const item of registry.nav) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.className = 'df-nav-link';
    a.href = resolvePath(item.href);
    a.textContent = item.label;
    if (item.id === activeId) {
      a.classList.add('is-active');
      a.setAttribute('aria-current', 'page');
    }
    li.appendChild(a);
    navList.appendChild(li);
  }
  desktopWrap.appendChild(navList);

  let closeModelsMenu = () => {};
  if (registry.models.length > 0) {
    const modelsWrap = document.createElement('div');
    modelsWrap.className = 'df-nav-models-wrap';

    const modelsBtn = document.createElement('button');
    modelsBtn.type = 'button';
    modelsBtn.className = 'df-nav-models-btn';
    modelsBtn.setAttribute('aria-expanded', 'false');
    modelsBtn.setAttribute('aria-haspopup', 'true');
    const isModelActive = registry.models.some((m) => m.id === activeId);
    if (isModelActive) {
      modelsBtn.classList.add('is-active');
    }

    const modelsBtnLabel = document.createElement('span');
    modelsBtnLabel.textContent = 'Models';
    modelsBtn.appendChild(modelsBtnLabel);
    modelsBtn.appendChild(
      createSvgIcon(
        '0 0 16 16',
        '<path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
        'df-nav-chevron'
      )
    );
    modelsBtn.lastChild.setAttribute('width', '14');
    modelsBtn.lastChild.setAttribute('height', '14');

    const modelsMenu = document.createElement('ul');
    modelsMenu.className = 'df-nav-models-menu';
    modelsMenu.id = 'df-nav-models-menu';
    modelsMenu.hidden = true;
    modelsBtn.setAttribute('aria-controls', modelsMenu.id);

    for (const model of registry.models) {
      modelsMenu.appendChild(buildModelListItem(model, activeId, () => closeModelsMenu(false)));
    }

    closeModelsMenu = (restoreFocus = false) => {
      if (modelsMenu.hidden) return;
      modelsMenu.hidden = true;
      modelsBtn.setAttribute('aria-expanded', 'false');
      if (restoreFocus) modelsBtn.focus();
    };

    const openModelsMenu = () => {
      modelsMenu.hidden = false;
      modelsBtn.setAttribute('aria-expanded', 'true');
    };

    modelsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (modelsMenu.hidden) {
        openModelsMenu();
      } else {
        closeModelsMenu(false);
      }
    });

    modelsBtn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        openModelsMenu();
        const firstLink = modelsMenu.querySelector('a');
        if (firstLink) firstLink.focus();
      }
    });

    modelsMenu.addEventListener('keydown', (e) => {
      const items = Array.from(modelsMenu.querySelectorAll('a'));
      const idx = items.indexOf(document.activeElement);
      if (e.key === 'Escape') {
        e.preventDefault();
        closeModelsMenu(true);
      } else if (e.key === 'ArrowDown' && items.length > 0) {
        e.preventDefault();
        items[(idx + 1) % items.length].focus();
      } else if (e.key === 'ArrowUp' && items.length > 0) {
        e.preventDefault();
        items[(idx - 1 + items.length) % items.length].focus();
      }
    });

    document.addEventListener(
      'click',
      (e) => {
        if (!modelsWrap.contains(e.target)) {
          closeModelsMenu(false);
        }
      },
      { signal }
    );

    modelsWrap.append(modelsBtn, modelsMenu);
    desktopWrap.appendChild(modelsWrap);
  }

  navEl.appendChild(desktopWrap);

  const hamburger = document.createElement('button');
  hamburger.type = 'button';
  hamburger.className = 'df-nav-hamburger';
  hamburger.setAttribute('aria-label', 'Open navigation menu');
  hamburger.setAttribute('aria-expanded', 'false');
  hamburger.setAttribute('aria-controls', 'df-nav-drawer');
  hamburger.appendChild(
    createSvgIcon(
      '0 0 24 24',
      '<path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>',
      ''
    )
  );
  hamburger.firstChild.setAttribute('width', '20');
  hamburger.firstChild.setAttribute('height', '20');
  navEl.appendChild(hamburger);

  const backdrop = document.createElement('div');
  backdrop.className = 'df-nav-backdrop';
  backdrop.hidden = true;

  const drawer = document.createElement('div');
  drawer.className = 'df-nav-drawer';
  drawer.id = 'df-nav-drawer';
  drawer.setAttribute('role', 'dialog');
  drawer.setAttribute('aria-modal', 'true');
  drawer.setAttribute('aria-label', 'Navigation menu');
  drawer.hidden = true;

  const drawerHead = document.createElement('div');
  drawerHead.className = 'df-nav-drawer-head';

  const drawerTitle = document.createElement('p');
  drawerTitle.className = 'df-nav-drawer-title';
  drawerTitle.textContent = 'DFSAR South Pole';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'df-nav-close';
  closeBtn.setAttribute('aria-label', 'Close navigation menu');
  closeBtn.appendChild(
    createSvgIcon(
      '0 0 24 24',
      '<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>',
      ''
    )
  );
  closeBtn.firstChild.setAttribute('width', '18');
  closeBtn.firstChild.setAttribute('height', '18');

  drawerHead.append(drawerTitle, closeBtn);
  drawer.appendChild(drawerHead);

  const closeDrawer = (restoreFocus = false) => {
    if (drawer.hidden) return;
    drawer.classList.remove('is-open');
    drawer.hidden = true;
    backdrop.hidden = true;
    hamburger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) hamburger.focus();
  };

  const openDrawer = () => {
    closeModelsMenu(false);
    backdrop.hidden = false;
    drawer.hidden = false;
    hamburger.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => {
      drawer.classList.add('is-open');
      closeBtn.focus();
    });
  };

  const drawerList = document.createElement('ul');
  drawerList.className = 'df-nav-drawer-list';
  for (const item of registry.nav) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.className = 'df-nav-drawer-link';
    a.href = resolvePath(item.href);
    a.textContent = item.label;
    if (item.id === activeId) {
      a.classList.add('is-active');
      a.setAttribute('aria-current', 'page');
    }
    a.addEventListener('click', () => closeDrawer(false));
    li.appendChild(a);
    drawerList.appendChild(li);
  }
  drawer.appendChild(drawerList);

  if (registry.models.length > 0) {
    const modelsHeading = document.createElement('p');
    modelsHeading.className = 'df-nav-drawer-section-label';
    modelsHeading.textContent = 'Models';
    drawer.appendChild(modelsHeading);

    const drawerModelsList = document.createElement('ul');
    drawerModelsList.className = 'df-nav-drawer-list';
    for (const model of registry.models) {
      drawerModelsList.appendChild(
        buildModelListItem(model, activeId, () => closeDrawer(false))
      );
    }
    drawer.appendChild(drawerModelsList);
  }

  hamburger.addEventListener('click', openDrawer);
  closeBtn.addEventListener('click', () => closeDrawer(true));
  backdrop.addEventListener('click', () => closeDrawer(true));

  drawer.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeDrawer(true);
      return;
    }
    if (e.key === 'Tab') {
      const focusable = Array.from(
        drawer.querySelectorAll('a[href], button:not([disabled])')
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        closeModelsMenu(true);
        if (!drawer.hidden) closeDrawer(true);
      }
    },
    { signal }
  );

  container.append(backdrop, drawer);
}

/**
 * Render the restrained site footer with primary links and presenter shortcut.
 * (Scientific caveat and Moon map credit appear once on the Home page only.)
 * @param {string|HTMLElement} containerId
 */
export function renderFooter(containerId) {
  ensureStyles();
  const container = getContainer(containerId);
  if (!container) return;

  container.classList.add('df-site-footer');
  container.innerHTML = '';

  const inner = document.createElement('div');
  inner.className = 'df-footer-inner';

  const meta = document.createElement('div');
  meta.className = 'df-footer-meta';

  const links = [
    { label: 'Home', href: 'index.html' },
    { label: 'DFSAR Preprocessing', href: 'pages/preprocessing.html' },
    { label: 'OHRC', href: 'pages/ohrc.html' },
    { label: 'Merge', href: 'pages/merge.html' },
    { label: 'Model 1', href: 'pages/model1.html' },
    { label: 'Model 2', href: 'pages/model2.html' },
    { label: 'Reference & glossary', href: 'index.html#reference' }
  ];

  for (const item of links) {
    const a = document.createElement('a');
    a.className = 'df-footer-link';
    a.href = resolvePath(item.href);
    a.textContent = item.label;
    meta.appendChild(a);
  }

  const presenterHint = document.createElement('p');
  presenterHint.className = 'df-footer-hint';
  presenterHint.append('Press ');
  const kbd = document.createElement('kbd');
  kbd.className = 'df-kbd';
  kbd.textContent = 'P';
  presenterHint.append(kbd, ' for presenter mode');

  meta.appendChild(presenterHint);
  inner.append(meta);
  container.appendChild(inner);
}

/**
 * Build or return the presenter mode overlay DOM node.
 * @returns {HTMLElement}
 */
function ensurePresenterOverlay() {
  let overlay = document.getElementById('df-presenter-overlay');
  if (overlay) return overlay;

  overlay = document.createElement('div');
  overlay.id = 'df-presenter-overlay';
  overlay.className = 'df-presenter-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'df-presenter-title');
  overlay.hidden = true;

  const panel = document.createElement('div');
  panel.className = 'df-presenter-panel';

  const head = document.createElement('div');
  head.className = 'df-presenter-head';

  const titleWrap = document.createElement('div');
  const title = document.createElement('h2');
  title.id = 'df-presenter-title';
  title.className = 'df-presenter-title';
  title.textContent = 'Presenter mode';

  const sub = document.createElement('p');
  sub.id = 'df-presenter-sub';
  sub.className = 'df-presenter-sub';
  sub.textContent = 'Page: current view';
  titleWrap.append(title, sub);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'df-presenter-btn';
  closeBtn.textContent = 'Close (Esc)';
  closeBtn.addEventListener('click', () => setPresenterActive(false));

  head.append(titleWrap, closeBtn);

  const note = document.createElement('p');
  note.className = 'df-presenter-note';
  note.textContent = DISCLAIMER_TEXT;

  const controls = document.createElement('div');
  controls.className = 'df-presenter-controls';

  const scaleBtn = document.createElement('button');
  scaleBtn.type = 'button';
  scaleBtn.className = 'df-presenter-btn';
  scaleBtn.setAttribute('aria-pressed', String(presenterState.largeType));
  scaleBtn.textContent = 'Larger projector type';
  scaleBtn.addEventListener('click', () => {
    presenterState.largeType = !presenterState.largeType;
    document.body.classList.toggle('df-presenter-large-type', presenterState.largeType);
    scaleBtn.setAttribute('aria-pressed', String(presenterState.largeType));
  });

  controls.appendChild(scaleBtn);

  const jumpGrid = document.createElement('ul');
  jumpGrid.id = 'df-presenter-grid';
  jumpGrid.className = 'df-presenter-grid';

  panel.append(head, note, controls, jumpGrid);
  overlay.appendChild(panel);

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      setPresenterActive(false);
    }
  });

  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      const focusable = Array.from(
        overlay.querySelectorAll('a[href], button:not([disabled])')
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  document.body.appendChild(overlay);
  return overlay;
}

/**
 * Populate presenter overlay page links from the cached or fetched registry.
 * @param {HTMLElement} overlay
 */
async function populatePresenterOverlay(overlay) {
  const sub = overlay.querySelector('#df-presenter-sub');
  const grid = overlay.querySelector('#df-presenter-grid');
  if (!grid) return;

  let registry = registryCache;
  if (!registry) {
    try {
      registry = await loadRegistry();
    } catch {
      registry = { nav: [], models: [] };
    }
  }

  const activeId = presenterState.currentPageId || inferCurrentPageId(registry);
  const activeItem = registry.nav.find((item) => item.id === activeId);
  if (sub) {
    const label = activeItem ? activeItem.label : document.title || 'Current view';
    sub.textContent = `Current page: ${label} · Press P or Esc to close`;
  }

  grid.innerHTML = '';
  registry.nav.forEach((item, index) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.className = 'df-presenter-jump';
    a.href = resolvePath(item.href);
    if (item.id === activeId) {
      a.classList.add('is-active');
      a.setAttribute('aria-current', 'page');
    }

    const num = document.createElement('span');
    num.className = 'df-presenter-key';
    num.textContent = String(index + 1).padStart(2, '0');

    const text = document.createElement('span');
    text.textContent = item.label;

    a.append(num, text);
    a.addEventListener('click', () => setPresenterActive(false));
    li.appendChild(a);
    grid.appendChild(li);
  });
}

/**
 * Show or hide the presenter mode overlay.
 * @param {boolean} nextState
 */
function setPresenterActive(nextState) {
  ensureStyles();
  const overlay = ensurePresenterOverlay();
  presenterState.active = Boolean(nextState);
  document.body.classList.toggle('df-presenter-active', presenterState.active);

  if (presenterState.active) {
    presenterState.previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    overlay.hidden = false;
    populatePresenterOverlay(overlay);
    const closeBtn = overlay.querySelector('button');
    if (closeBtn) closeBtn.focus();
  } else {
    overlay.hidden = true;
    if (presenterState.previousFocus && presenterState.previousFocus.isConnected) {
      presenterState.previousFocus.focus();
    }
    presenterState.previousFocus = null;
  }
}

/**
 * Listen for the 'P' key (without modifiers, outside form fields) to toggle presenter mode.
 */
export function initPresenterMode() {
  ensureStyles();
  if (presenterState.initialized || typeof document === 'undefined') {
    return;
  }
  presenterState.initialized = true;

  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const target = e.target;
    if (
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }

    if (e.key === 'p' || e.key === 'P') {
      e.preventDefault();
      setPresenterActive(!presenterState.active);
    } else if (e.key === 'Escape' && presenterState.active) {
      e.preventDefault();
      setPresenterActive(false);
    }
  });
}

/**
 * Shared single setup call for every page. Always renders navigation, footer,
 * and presenter mode even if page-specific data loading later fails.
 * @param {{ page?: string, navId?: string|HTMLElement, footerId?: string|HTMLElement }} [options]
 */
export async function initPage(options = {}) {
  const { page, navId = 'nav', footerId = 'footer' } = options;
  try {
    renderFooter(footerId);
    initPresenterMode();
    await renderNav(navId, page);
  } catch (err) {
    console.error('initPage error:', err);
  }
}

/**
 * Compatibility initializer used by merged module pages (Model 2, Merge, OHRC).
 * Delegates cleanly to initPage while omitting repeated disclaimer banners.
 * @param {string|HTMLElement} [navId='nav']
 * @param {string|HTMLElement} [disclaimerId='disclaimer']
 * @param {string} [currentPageId]
 */
export async function initNav(navId = 'nav', disclaimerId = 'disclaimer', currentPageId) {
  const discEl = getContainer(disclaimerId);
  if (discEl) {
    discEl.innerHTML = '';
    discEl.hidden = true;
  }
  return initPage({ page: currentPageId, navId, footerId: 'footer' });
}

/**
 * Display a visible inline error panel inside a page container when a fetch fails.
 * Includes the failing URL and a helpful Live Server / http.server hint.
 * @param {string|HTMLElement} target
 * @param {string} title
 * @param {unknown} err
 * @param {string} [failedUrl]
 */
export function showPageError(target, title, err, failedUrl) {
  const container =
    typeof target === 'string'
      ? document.getElementById(target) || document.querySelector(target)
      : target;
  if (!container) return;

  const msg = err && err.message ? err.message : String(err || 'Unknown error');
  const panel = document.createElement('div');
  panel.className = 'error-panel';
  panel.setAttribute('role', 'alert');

  const h = document.createElement('strong');
  h.textContent = title || 'Failed to load data';

  const p = document.createElement('p');
  p.textContent = msg;

  panel.append(h, p);

  if (failedUrl) {
    const urlLine = document.createElement('p');
    urlLine.className = 'error-url';
    urlLine.textContent = `URL: ${failedUrl}`;
    panel.appendChild(urlLine);
  }

  const hint = document.createElement('p');
  hint.className = 'error-hint';
  hint.textContent = 'Serve the folder via "python -m http.server 8000" or VS Code Live Server so local files load.';
  panel.appendChild(hint);

  container.prepend(panel);
}

