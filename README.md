# Chandrayaan-2 DFSAR Lunar South Polar Radar-Proxy Ice Research

An offline-first, no-backend static research site presenting data preprocessing and Model 1 screening across seven Chandrayaan-2 Dual-Frequency Synthetic Aperture Radar (DFSAR) acquisitions over the lunar south pole.

> **Module status:** DFSAR / OHRC / Merge Preprocessing done · Model 1 done · Model 2 done · Model 4 (TLRAA) done (Model 3 scheduled).
>
> **No confirmed ice was found.** Every value is a radar proxy; indices (PILR and RCI) are rankings, not probabilities. Because the products provide amplitude-only LH and LV channels without complex Stokes phase, true CPR and DOP cannot be computed.

---

## 1. Quick Start (Run Locally)

Because browsers block `fetch()` requests to local JSON and binary grid files (`.u8`, `.u16`, `.f16`) over `file://`, serve the folder through any local HTTP server:

```bash
python -m http.server 8000
```

Then open [http://localhost:8000/](http://localhost:8000/). You can also open the folder in VS Code and click **"Open with Live Server"** on `index.html`. Zero external network calls or build steps are required at runtime.

---

## 2. Site Structure + Models Menu

1. **Home (`index.html`)** — Interactive Three.js 3D Moon hero (4K color, displacement, and normal maps), concise project scope, the primary scientific qualification statement, the 5-rung evidence ladder, entry cards (DFSAR Preprocessing, OHRC Preprocessing, DEM–DFSAR–OHRC Merge, Model 1, Model 2, Models 3–4 coming soon), NASA Moon map credit, and a collapsed Reference drawer (PILR/RCI definitions, glossary, contributions, Kaggle links).
2. **DFSAR Preprocessing (`pages/preprocessing.html`)** — Tabbed analytical workspace with deep-linkable URL hashes:
   - `#overview`: Horizontal 5-stage clickable pipeline, draggable Before/After 5x5 Lee filter comparison, and scene-level `processing_record` metrics.
   - `#scenes`: Interactive 7-scene explorer auto-loading test scene `2025-10-03` with valid-bounds zoom/pan fit, scale bar, 9 raw binary grid layers, interpolated `ge0..ge13` threshold overlay, `log10(PPR)` histogram, joint LH/LV density plot, layer swipe, region stats box, and distance ruler.
   - `#patches`: Real 4 m patch inspector decoding Float16 `patches.f16` and Int8 `labels.i8` across all 7 scenes, with live threshold relabeling and label diagnostics.
   - `#calculator`: Separate linear-power PPR and NPD calculators plus a scene-specific dB threshold checker explaining the `|NPD| < 0.13` geometric impossibility.
   - `#quality`: 42-file source integrity table, 92 automated audit checks with status filters, georeference corner error table, and patch quantile statistics.
   - `#fixes`: Seven documented preprocessing issues and corrections.
   - `#bands`: Six-band GeoTIFF stack specification and patch layout.
3. **OHRC (`pages/ohrc.html`)** — OHRC optical preprocessing stage flow and quicklook comparisons.
4. **Merge (`pages/merge.html`)** — Co-registration and merging workflow across LOLA DEM, DFSAR, and OHRC datasets (`dem-dfsar-ohrc-merge.ipynb`).
5. **Model 1 (`pages/model1.html`)** — Sticky section sidebar linking `#summary`, `#experiments`, `#results`, `#reality-checks`, `#candidate-figures` (the 3 GeoTIFF visualizations: overview, unrolled swath, 6×6 km hotspot detail), `#candidate-map` (interactive 128 m explorer, score distribution, 12 plateau zones), `#calibration`, `#limitations`, and `#downloads`.
6. **Model 2 (`pages/model2.html`)** — Unsupervised K-Means radar-signature characterisation and clustering on the 20 m DFSAR-DEM grid.
7. **Model 4 — TLRAA (`pages/model4.html`)** — Interactive 11-slide walkthrough for Terrain-Aware Lunar Radar Anomaly Attribution (`MODEL4_README.md`).

Legacy standalone URLs (`pages/explorer.html`, `pages/patchlab.html`, `pages/calculator.html`, `pages/gallery.html`, `pages/downloads.html`, `pages/about.html`) redirect automatically to their new sections.

---

## 3. Project Folder Structure

```text
ICE Estimation/
|-- index.html                 # Home landing page + 3D Moon + evidence ladder + Reference drawer
|-- models.registry.json       # Navigation registry (Home, Preprocessing, Model 1 + Models 2-4 slots)
|-- README.md                  # Documentation and local run guide
|-- .gitignore                 # Excludes large raw archives/checkpoints/GeoTIFFs from git
|-- MODEL4_README.md             # Model 4 (TLRAA) documentation
|-- css/
|   |-- main.css               # Unified desaturated dark-space stylesheet and accessible controls
|   `-- model4.css             # Styling for Model 4 (TLRAA) walkthrough
|-- js/
|   |-- paths.js               # Single ROOT-based assetUrl() / rootUrl() helper via import.meta.url
|   |-- nav.js                 # Shared initPage() / initNav(), single-row nav, Models dropdown, footer, presenter mode
|   |-- data.js                # Binary .u8/.u16/.f16 decoders, stereographic math, colour ramps, markdown
|   |-- preprocessing.js       # Logic for all 7 DFSAR Preprocessing tabs and Scene Explorer
|   |-- model1.js              # Logic for Model 1 experiments, charts, reality checks, crops, downloads
|   |-- model4-data.js         # Embedded metrics and slide data for Model 4 (TLRAA)
|   `-- model4.js              # Interactive walkthrough and SVG chart engine for Model 4 (TLRAA)
|-- pages/
|   |-- preprocessing.html     # DFSAR Preprocessing workspace
|   |-- ohrc.html              # OHRC Preprocessing workflow & quicklooks
|   |-- merge.html             # DEM–DFSAR–OHRC merge workflow
|   |-- model1.html            # Model 1 scientific report, 3 TIFF figures & candidate zones
|   |-- model2.html            # Model 2 unsupervised radar-signature clustering
|   |-- model4.html            # Model 4 (TLRAA) 11-slide attribution walkthrough
|   `-- *.html                 # Lightweight redirects for legacy standalone URLs
|-- dem-dfsar-ohrc-merge.ipynb # Merged DEM–DFSAR–OHRC processing notebook
|-- assets/
|   |-- fonts/                 # Self-hosted Source Serif 4 and Inter WOFF2 files
|   |-- moon/                  # 4096x2048 and 2048x1024 color, displacement, and normal textures
|   `-- vendor/                # Locally vendored Three.js r128
|-- downloads/
|   |-- gbm-pixel_model.json
|   |-- gbm-region_model.json
|   |-- ch2_sar_ncxl_20251003t123305739_gbm-pixel_candidate_map.tif
|   |-- blind-region_best.pt
|   |-- emulate-pixel_best.pt
|   |-- isro-preprocessing.ipynb
|   |-- isro-1.ipynb
|   `-- isro-2.ipynb
`-- web_assets/                # Packaged binary grids, 4 m patches, quicklooks, crops, and JSON metadata
```

---

## 4. Adding Model 3

1. Add the new page under `pages/model3.html` (importing `initPage({ page: 'model3' })` from `../js/nav.js`) and its module under `js/model3.js`.
2. Update the `model3` entry in `models.registry.json` with `"status": "ready"` and `"page": "pages/model3.html"`.
3. The Models dropdown and mobile drawer automatically enable the link without touching existing pages.

---

## 5. Attribution

- **Moon map:** NASA Scientific Visualization Studio, CGI Moon Kit (LRO LROC and LOLA data). *Optimised for appearance, not for science.*
- **Radar data:** ISRO Chandrayaan-2 DFSAR products (ISSDC).
