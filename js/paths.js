/**
 * Shared path resolution rooted at the project directory via import.meta.url.
 * Safely handles folder names containing spaces, nested pages (pages/*.html),
 * and deployment under any HTTP origin or subpath.
 */

const ROOT = new URL('../', import.meta.url);

/**
 * Resolve a path under `web_assets/` to an absolute URL.
 * @param {string} p Path relative to `web_assets/`, e.g. `preprocessing/scenes.json`
 * @returns {string}
 */
export const assetUrl = (p) =>
  new URL('web_assets/' + String(p || '').replace(/^\/+/, ''), ROOT).href;

/**
 * Resolve a path relative to the project root to an absolute URL.
 * @param {string} p Path relative to project root, e.g. `pages/model1.html`
 * @returns {string}
 */
export const rootUrl = (p) =>
  new URL(String(p || '').replace(/^\/+/, ''), ROOT).href;
