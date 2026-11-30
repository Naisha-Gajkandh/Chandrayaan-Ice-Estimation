# Web asset guide
Serve this folder with VS Code Live Server (fetch() needs http).  Nothing here is confirmed ice: every value is a radar proxy.

## Folders
- preprocessing/  (Preprocessing page)  scenes.json, integrity.json, package_summary.json, audit_checks.json, label_diagnostics.json, band_definition.json, dataset_readme.md,
                  fixes_timeline.json, grids/<scene>/ (layers + manifest.json), patches/<scene>/ (patches.f16, labels.i8, patches.json)
- model/          (Model page)          metrics.json, config.json, training_history.json, calibration.json, experiment_meta.json, selftests.json, reality_checks.json,
                  persistence.json, model_fixes_timeline.json, pr_curve.png, grids/<scene>/
- index.json lists scenes and where their data is.

## Grid layers (row-major, little-endian, H = grid_h rows, W = grid_w columns)
value = raw / scale + offset ; raw == nodata -> no data.
cell centre: x = x0 + (col + 0.5) * cell_m ; y = y0 - (row + 0.5) * cell_m   (metres, Moon south-polar stereographic)
lat = 2*atan(hypot(x, y) / (2*1737400)) in degrees - 90 ; lon = atan2(x, y) in degrees. Only show lat/lon when scenes.json says georef_ok.
JS:  const buf = await (await fetch(url)).arrayBuffer(); const a = spec.dtype === 'u16' ? new Uint16Array(buf) : new Uint8Array(buf);
Layers in preprocessing grids: lh, lv (dB), ppr_log10, npd, inc (deg), valid, pilr (share of pixels above the scene threshold), ge0..ge13 (share of pixels with PPR >= thresholds in manifest.thresholds).
Threshold slider: pick the two neighbouring ge layers of the chosen PPR and interpolate. Histograms in manifest.hist give the pixel-level distribution.
Patches: patches.f16 is float16 [n, 5, 64, 64] (LH, LV, PPR, NPD, incidence; NaN = unobserved), labels.i8 is int8 [n, 64, 64] (-1 invalid, 0 negative, 1 positive).
Naming: use 'candidate score' or 'Radar Candidate Index (percentile)'.  Never 'probability of ice'.

## Added in v2
- images/images_index.json: every PNG with title, colour range (vmin/vmax) and geographic bounds. scenes/<scene>/<layer>.png are transparent where there is no data. crops/ are 512x512 px at 4 m around Shackleton and each candidate zone
  (name_lh/lv/ppr/label.png; marker_px is the site position inside the crop). patch_sheets/<scene>/<channel>.png are 10-column sprite sheets of 64 px tiles in patches.json order.
- content/: written pages (markdown), glossary.json, evidence_ladder.json, index_definitions.json, links.json.
- model/: craters.json, candidate_map_summary.json, label_settings.json, experiments_overview.json, scene_medians.json, stats.json, legacy report (verdict lines wrong: do not display).
- bundle_manifest.json: file counts, problems found, and what is and is not included.
