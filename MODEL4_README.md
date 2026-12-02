# Model 4 (TLRAA): Terrain-Aware Lunar Radar Anomaly Attribution

This document describes how to run the **Model 4 (TLRAA)** presentation walkthrough and how to add or replace the residual map figure without altering any teammate pages.

## Files Added for Model 4

- `pages/model4.html` — 11-slide interactive presentation page (`S0` to `S10`, `#s0` to `#s10`)
- `css/model4.css` — Isolated Model 4 styles (`model4-` prefixed classes and IDs)
- `js/model4-data.js` — Single source of truth for all Model 4 metrics, tables, pipeline steps, and presenter notes
- `js/model4.js` — Interactive walkthrough engine, custom themed SVG charts, residual calculator, sortable table, and file explorer
- `models.registry.json` — Minimal integration updating only the `model4` entry so `Model 4 (TLRAA)` appears inside the shared **Models** dropdown

## How to Run Locally

Because ES modules and `fetch('models.registry.json')` require HTTP(S) rather than `file://`, start a static local server from the repository root:

```bash
python -m http.server 8000
```

Then open:

- Main site: `http://localhost:8000/`
- Model 4 page directly: `http://localhost:8000/pages/model4.html` (or select **Models → Model 4 (TLRAA)** from any page)
- Direct slide deep-link: `http://localhost:8000/pages/model4.html#s6`

## How to Add or Replace `assets/residual_maps.png`

Slide **S9 (Strongest anomalies)** displays `assets/residual_maps.png` (referenced as `../assets/residual_maps.png` from `pages/model4.html`) with the caption:

> `LH/LV residual and robust Z-score maps (validation pixels only)`

1. Export your residual and robust Z-score map figure as a PNG named `residual_maps.png`.
2. Place or overwrite it at:
   `assets/residual_maps.png`
3. Reload `pages/model4.html#s9` in the browser. If `assets/residual_maps.png` is missing, the page automatically shows a styled placeholder card until the file is added.

## Keyboard Shortcuts on Model 4

- `←` / `→`: Previous / Next slide
- `N`: Toggle Presenter Notes drawer
- `F`: Toggle Full screen
- `P`: Site-wide Presenter Mode overlay (from shared `js/nav.js`)
