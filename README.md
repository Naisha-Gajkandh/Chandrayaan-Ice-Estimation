# Chandrayaan-2 DFSAR Lunar South Polar Radar-Proxy Ice Research

A modular, fully offline static scientific research platform presenting polarimetric radar-proxy analysis, data preprocessing, and preliminary candidate screening (Model 1) on Chandrayaan-2 Dual-Frequency Synthetic Aperture Radar (DFSAR) lunar south pole acquisitions.

---

### **THE ONE RULE THAT OVERRIDES EVERYTHING**
> **No confirmed ice was found.** Every value presented in this project is a radar proxy; indices (PILR, RCI) are rankings, not probabilities.
> True CPR (Circular Polarization Ratio) and DOP (Degree of Polarization) cannot be computed because the input products are amplitude-only LH/LV data. PPR = LV/LH power and NPD = (LH - LV)/(LH + LV) are proxies, and labels are proxy labels.

---

## 1. Quick Start / How to Run Locally

This application is completely offline, client-side, and requires **no build step, no bundler, and zero runtime network calls**. To satisfy browser security restrictions when loading local binary arrays (`.u8`, `.u16`, `.f16`) and JSON manifests via `fetch()`, serve from a local HTTP server:

### Option A: Python HTTP Server (Recommended)
Open your terminal in the project directory and run:
```bash
python -m http.server 8000
```
Then visit **[http://localhost:8000/](http://localhost:8000/)** in your browser.

### Option B: VS Code Live Server
1. Open this project directory in VS Code.
2. Ensure the "Live Server" extension is installed.
3. Right-click `index.html` and select **"Open with Live Server"**.

---

## 2. Project Architecture (Three Core Sections)

The platform is organized strictly into **three main sections**:

1. **Home (`index.html`)**: Interactive 3D Moon hero with real NASA LRO elevation displacement and normal maps, project introduction, research scope, scientific notice, and primary navigation.
2. **Model 1 (`pages/model1.html`)**: Complete scientific research hub covering the 4 modeling experiments, corrected verdicts with a legacy notebook toggle, quantitative training histories, feature importances, interactive candidate map explorer (with 12 unordered plateau zones), reality checks, and training methodology.
3. **DFSAR Preprocessing (`pages/preprocessing.html`)**: Full instrument calibration hub consolidating the 10-step pipeline, interactive 7-scene radar layer explorer (9 layers), 14-step PPR threshold slider with live histogram, real 4 m patch laboratory (64x64 px channels), 512 px candidate crops, and the 92-item integrity audit suite.

```
Chandrayaan-Ice-Estimation/
|-- index.html                 # 1. HOME: 3D interactive Moon, introduction, primary navigation
|-- models.registry.json       # Modular navigation registry for Model 1 and future models
|-- README.md                  # Project documentation and reproduction guide
|-- .gitignore                 # Excludes raw archives, 30MB+ TIFFs, and model weights
|-- css/
|   `-- main.css               # Unified project stylesheet with palette tokens & typography
|-- js/
|   |-- nav.js                 # Universal navigation, drawer, presenter mode & path resolver
|   `-- data.js                # Binary grid loader, float16 decoder, colour ramps, LUTs
|-- pages/
|   |-- model1.html            # 2. MODEL 1: Experiments, metrics, map explorer & reality checks
|   `-- preprocessing.html     # 3. DFSAR PREPROCESSING: Pipeline, scene explorer, patches, crops, audits
|-- assets/
|   |-- fonts/                 # Self-hosted Source Serif 4 and Inter WOFF2 fonts
|   |-- moon/                  # 4K & 2K LRO LOLA/LROC color, displacement & normal textures
|   `-- vendor/                # Locally vendored Three.js r128 (zero runtime CDN calls)
|-- web_assets/                # Preprocessed research data assets
|   |-- content/               # Research markdown documentation, glossary & evidence ladder
|   |-- images/                # Calibrated scene quicklooks, 512px crops & patch sheets
|   |-- model/                 # Evaluation metrics, training histories, calibration LUT & candidate grids
|   `-- preprocessing/         # 7-scene manifests, binary grids (.u8, .u16) & patches (.f16, .i8)
|-- isro-preprocessing (1).ipynb # Preprocessing replication notebook
|-- isro-1 (1).ipynb           # Model 1 training replication notebook
`-- isro-2 (2).ipynb           # Integrity & multi-scene validation notebook
```

---

## 3. How to Add Models 2, 3, and 4 (Modularity)

The website is engineered with a modular registry pattern so additional models can be added by team members without modifying the core layout:

1. **Update `models.registry.json`**:
   Change the model's status from `"coming_soon"` to `"ready"` and specify its page path:
   ```json
   {
     "id": "model2",
     "name": "Model 2",
     "subtitle": "Multi-temporal persistence",
     "status": "ready",
     "module": "js/model2.js",
     "page": "pages/model2.html",
     "navLabel": "Model 2"
   }
   ```
2. **Create the HTML Page in `pages/`** (e.g. `pages/model2.html`):
   Use `pages/model1.html` as the standard template. Include `main.css`, import `initNav('nav', 'disclaimer', 'model2')` from `../js/nav.js`, and load model artifacts from `../web_assets/`.
3. **Automatic Navigation Integration**:
   The header dropdown, drawer, and keyboard jump menu read `models.registry.json` dynamically and will immediately expose the new model page.

---

## 4. Key Scientific and Visual Standards

- **Restrained Lunar Palette**: Strict adherence to deep space navy (`#101820` / `#0c1422`), surface subtle (`#19232d`), muted slate (`#55677d`), silver (`#9da8b0`), moon white (`#f1f0e9`), pale ice (`#d5e2e4`), and lunar gold accent (`#b49a68`). Zero forbidden neon/rainbow colormaps (jet, viridis, turbo) in user visualisations.
- **High-Contrast Readability**: White-on-white text issues have been eliminated; all data readouts, labels, legends, and tables use high-contrast foreground colors on dark neutral backgrounds (contrast ratio >= 7:1).
- **Direct Binary Decoding**: Radar layers (LH, LV, PPR, NPD, PILR, RCI) are decoded directly on the client from raw binary arrays (`.u8`, `.u16`) with explicit linear scale/offset transformations and monotonic ramps.
- **Georeference Verification**: Exact Moon south-polar stereographic coordinates are exposed only for verified L-band acquisitions (`georef_ok: true`). Unverified scenes display meter coordinates and are tagged `"georeference unverified"`.
- **Flat Candidate Plateau**: All 12 candidate zones cluster on an empirical plateau (43.2% - 43.5%). They are presented strictly as an unordered list and never ranked by score.
- **Degree of Polarization (DOP) Geometry**: Technical documentation explains why PPR > 1.589 strictly forces |NPD| > 0.227 in test scene 20251003, showing why circular polarization degree compatibility (|NPD| < 0.13) cannot be cited as evidence.

---

## 5. Keyboard Shortcuts

- <kbd>P</kbd>: Toggle **Presenter Mode** (enlarges typography, centers viewport, and opens quick slide stepper).
- <kbd>Esc</kbd>: Closes presenter mode, mobile drawer, and interactive modals.

---

## 6. Credits & Data Attribution

- **Moon Basemap**: NASA Scientific Visualization Studio, CGI Moon Kit (LRO LROC and LOLA elevation data). *Optimized for appearance, not for science.*
- **Radar Data**: ISRO Chandrayaan-2 DFSAR (Dual-Frequency Synthetic Aperture Radar) Level-1 and Level-2 data products, Indian Space Science Data Centre (ISSDC).
