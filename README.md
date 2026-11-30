# Chandrayaan-2 DFSAR Lunar South Pole Radar-Proxy Candidate Screening

A modular, fully offline static web application presenting scientific radar-proxy data preprocessing and preliminary candidate screening (Model 1) on Chandrayaan-2 Dual-Frequency Synthetic Aperture Radar (DFSAR) lunar south pole acquisitions.

---

### **THE ONE RULE THAT OVERRIDES EVERYTHING**
> **No confirmed ice was found.** Every value presented in this project is a radar proxy; indices (PILR, RCI) are rankings, not probabilities.
> True CPR (Circular Polarization Ratio) and DOP (Degree of Polarization) cannot be computed because the input products are amplitude-only LH/LV data. PPR = LV/LH power and NPD = (LH - LV)/(LH + LV) are proxies, and labels are proxy labels.

---

## 1. Quick Start / How to Run

This is a static web application with **no backend** and **zero runtime network requests**. To comply with browser CORS restrictions for binary `fetch()` calls on `.u8`, `.u16`, and `.f16` files, serve it through a local HTTP server:

### Option A: Python HTTP Server (Recommended)
Open your terminal in the project root directory and run:
```bash
python -m http.server 8000
```
Then navigate in your browser to:
[http://localhost:8000/](http://localhost:8000/)

### Option B: VS Code Live Server
1. Open this directory in VS Code.
2. Ensure the "Live Server" extension is installed.
3. Right-click `index.html` and click **"Open with Live Server"**.

---

## 2. Project Architecture & Folder Structure

```
ICE Estimation/
â”œâ”€â”€ index.html               # Home page with 3D Three.js interactive Moon hero
â”œâ”€â”€ models.registry.json     # Modular navigation registry for Models 1, 2, 3, 4
â”œâ”€â”€ README.md                # Project documentation and run guide
â”œâ”€â”€ css/
â”‚   â””â”€â”€ main.css             # Unified project stylesheet with lunar palette & typography
â”œâ”€â”€ js/
â”‚   â”œâ”€â”€ data.js              # Binary grid loader, float16 decoder, colour ramps, LUTs
â”‚   â””â”€â”€ nav.js               # Dynamic navbar, disclaimer banner, footer, presenter mode
â”œâ”€â”€ pages/
â”‚   â”œâ”€â”€ explorer.html        # Interactive 7-scene binary radar grid viewer & threshold slider
â”‚   â”œâ”€â”€ patchlab.html        # 64x64 patch inspector with Float16 decoding & live threshold
â”‚   â”œâ”€â”€ calculator.html      # Real-time proxy ratio calculator & NPD geometry constraint
â”‚   â”œâ”€â”€ preprocessing.html   # Pipeline step-flow, integrity audits (92 checks), calibrations
â”‚   â”œâ”€â”€ model1.html          # Model 1 experiments, verdicts, training, reality checks, zones
â”‚   â”œâ”€â”€ gallery.html         # Compliant monochromatic backscatter crops & scene overviews
â”‚   â”œâ”€â”€ downloads.html       # Client-side CSV export, Kaggle datasets, pipeline notebooks
â”‚   â””â”€â”€ about.html           # Project limitations, evidence ladder, and scientific glossary
â”œâ”€â”€ assets/
â”‚   â”œâ”€â”€ fonts/               # Self-hosted Source Serif 4 and Inter woff2 fonts
â”‚   â”œâ”€â”€ moon/                # 4K/2K color, displacement, and normal textures from LRO
â”‚   â””â”€â”€ vendor/              # Vendored Three.js r128 (local, no CDN)
â””â”€â”€ web_assets/             # Preprocessed DFSAR grids, patches, models, and metadata
    â”œâ”€â”€ preprocessing/       # 7 scene binary grids (.u8, .u16) and 64x64 patches (.f16, .i8)
    â”œâ”€â”€ model/               # Model 1 evaluation metrics, calibration LUT, reality checks
    â”œâ”€â”€ images/              # Grayscale crops, quicklooks, and patch sheets
    â””â”€â”€ content/             # Scientific markdown documentation, ladder, glossary, links
```

---

## 3. How to Add Models 2, 3, and 4 (Modularity)

The website is explicitly designed for other team members to add subsequent research models without editing core pages:

1. **Register the Model in `models.registry.json`**:
   Update the model entry status from `"coming_soon"` to `"active"` and assign its file path:
   ```json
   {
     "id": "model2",
     "name": "Model 2: Multi-Temporal Persistence",
     "short_name": "Model 2",
     "status": "active",
     "path": "pages/model2.html",
     "description": "Multi-temporal cross-scene persistence..."
   }
   ```
2. **Create the HTML Page in `pages/`** (e.g. `pages/model2.html`):
   Use `pages/model1.html` as a template. Include `main.css`, import `initNav('nav', 'disclaimer')` from `../js/nav.js`, and load your model artifacts from `../web_assets/`.
3. **Automatic Navigation Updates**:
   The navbar, mobile drawer, and dropdown menus automatically read `models.registry.json` and will immediately link to the new model page.

---

## 4. Key Scientific & Visual Constraints Followed

- **Visual Palette**: Strict compliance with the project palette (Deep space navy `#0c1422`, Raised surface `#121c2c`, Slate blue `#55677d`, Silver `#b9bec4`, Moon white `#ece8de`, Pale ice `#d3dfe3`, Lunar gold `#b79c62`). Zero rainbow colormaps (jet, viridis, turbo) used in client renderings.
- **Binary Grid Rendering**: Radar layers (LH, LV, PPR, NPD, PILR, RCI) are decoded directly in JavaScript from raw binary arrays (`.u8` and `.u16`) with linear scale/offset transformations and custom monotonic ramps.
- **Georeference Verification**: Exact Moon south-polar stereographic coordinates are computed only for the 4 verified L-band scenes (`georef_ok = true`). The unverified scenes display meter coordinates and are tagged `"georeference unverified"`.
- **Flat Candidate Plateau**: All 12 candidate zones cluster on an empirical plateau (43.2% â€“ 43.5%). They are presented as an unordered list and never ranked by score.
- **DOP Impossibility**: Threshold analysis demonstrates why circular polarization compatibility cannot be cited as evidence in scene 20251003 (as PPR &gt; 1.589 mathematically forces |NPD| &gt; 0.227).

---

## 5. Keyboard Shortcuts & Features

- **P**: Toggle **Presenter Mode** (enlarges text, hides extraneous chrome, opens tour stepper).
- **Escape**: Closes modals, lightboxes, and menus.
- **Threshold Slider**: Dynamic client-side relabeling and live interpolation of log10(PPR) histograms.

---

## 6. Credits & Data Attribution

- **Moon 3D Basemap**: NASA Scientific Visualization Studio, CGI Moon Kit (LRO LROC and LOLA data). *Optimised for appearance, not for science.*
- **Radar Data**: ISRO Chandrayaan-2 DFSAR (Dual-Frequency Synthetic Aperture Radar) Level-1 and Level-2 products, Indian Space Science Data Centre (ISSDC).
