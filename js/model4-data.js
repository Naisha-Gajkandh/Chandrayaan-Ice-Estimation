/**
 * Model 4: Terrain-Aware Lunar Radar Anomaly Attribution (TLRAA)
 * Single source of truth for all numerical data, band metadata, pipeline steps,
 * file outputs, and presenter notes.
 */

export const MODEL4_DATA = {
  meta: {
    id: 'model4',
    title: 'Terrain-Aware Radar Anomaly Attribution (TLRAA)',
    tag: 'CHANDRAYAAN-2 DFSAR SOUTH POLE',
    subtitle: 'Model 4: predict the radar signal terrain should produce, then flag what terrain cannot explain',
    heroDisclaimer: 'Terrain-conditioned radar residual anomalies. Not confirmed water ice.',
    closingDisclaimer: 'Terrain-conditioned radar residual anomalies. Not confirmed ice.',
    slideFooter: 'Model 4 / TLRAA / Faustini / NCXS Aug 2020',
    heroStats: [
      'Faustini crater',
      '20 m grid',
      'NCXS 8 Aug 2020',
      'RF + XGBoost'
    ]
  },

  studyArea: {
    facts: [
      { label: 'Region', value: 'Faustini crater' },
      { label: 'Centre coordinates', value: 'approx 77.0° E / 87.3° S' },
      { label: 'Region area', value: '1,043.35 km²' },
      { label: 'Approx ROI radius', value: '18.22 km' },
      { label: 'Grid resolution', value: '20 m common grid' },
      { label: 'DFSAR acquisition', value: 'NCXS 8 Aug 2020' }
    ],
    datasets: [
      {
        name: 'DFSAR',
        role: 'Targets',
        detail: 'Calibrated LH and LV sigma-zero backscatter (dB) from NCXS 8 Aug 2020.'
      },
      {
        name: 'DEM',
        role: 'Terrain inputs',
        detail: 'Elevation, slope, and 3×3 local elevation roughness aligned to the 20 m grid.'
      },
      {
        name: 'OHRC',
        role: 'NOT used in training',
        detail: 'Optical imagery reference only; excluded from Model 4 feature inputs and scoring.'
      }
    ],
    bands: [
      { band: 'Band 37', name: 'LH sigma-zero', unit: 'dB', role: 'Target', used: true },
      { band: 'Band 38', name: 'LV sigma-zero', unit: 'dB', role: 'Target', used: true },
      { band: 'Band 43', name: 'DEM elevation', unit: 'm', role: 'Input', used: true },
      { band: 'Band 44', name: 'Terrain slope', unit: 'degrees', role: 'Input', used: true },
      { band: 'Band 45', name: 'Roughness (3×3 local elevation std)', unit: 'm', role: 'Input', used: true },
      { band: 'Band 39', name: 'PPR proxy', unit: 'ratio', role: 'Available, not used as input', used: false },
      { band: 'Band 40', name: 'NPD proxy', unit: 'index', role: 'Available, not used as input', used: false },
      { band: 'Band 41', name: 'Incidence angle', unit: 'degrees', role: 'Available, not used as input', used: false }
    ],
    validityMask: {
      total: 2608279,
      segments: [
        { code: 0, label: 'Mask = 0', count: 1239569, color: '#5A677D' },
        { code: 16, label: 'Mask = 16', count: 138186, color: '#6F8FB8' },
        { code: 128, label: 'Mask = 128', count: 1230524, color: '#C2A25F' }
      ]
    },
    funnel: [
      { label: 'ROI pixels', count: 2608279, color: '#6F8FB8' },
      { label: 'Finite LH and LV', count: 651338, color: '#5B8DB8' },
      { label: 'Final valid pixels (mask = 128 & finite)', count: 592613, color: '#C2A25F' }
    ],
    ncxlNote: 'NCXL acquisitions (6 scenes, Sept–Nov 2025) had no finite LH/LV pixels inside this ROI, so Model 4 uses NCXS Aug 2020.'
  },

  ioSpec: {
    inputs: [
      { name: 'Elevation', band: 'Band 43', unit: 'm', range: '-3366.5 to -350.2 m', detail: 'DEM surface height relative to lunar reference.' },
      { name: 'Slope', band: 'Band 44', unit: 'degrees', range: '0.0067 to 39.28°', detail: 'Local terrain steepness from the 20 m DEM.' },
      { name: 'Roughness', band: 'Band 45', unit: 'm', range: '0.050 to 12.04 m', detail: '3×3 local elevation standard deviation.' }
    ],
    targets: [
      { name: 'LH sigma-zero', band: 'Band 37', unit: 'dB', range: '-32.70 to 9.43 dB', detail: 'Modelled independently by LH-RF and LH-XGB.' },
      { name: 'LV sigma-zero', band: 'Band 38', unit: 'dB', range: '-31.91 to 9.75 dB', detail: 'Modelled independently by LV-RF and LV-XGB.' }
    ],
    modelBlock: {
      title: '4 regressors: LH-RF, LH-XGB, LV-RF, LV-XGB',
      note: 'LH and LV are modelled independently.'
    },
    outputs: [
      'Predicted LH / LV (dB)',
      'Residuals (Actual − Predicted, dB)',
      'Robust Z-scores',
      'Anomaly flags (|Z| ≥ 3)',
      'Anomaly GeoTIFF',
      'CSVs & saved models (.joblib)'
    ],
    excluded: ['PPR', 'NPD', 'Incidence angle', 'OHRC']
  },

  pipelineSteps: [
    {
      step: 1,
      short: 'Load rasters',
      title: 'Load DFSAR and DEM-derived rasters (20 m grid)',
      detail: 'Ingest co-registered Band 37 (LH), Band 38 (LV), and DEM-derived Bands 43–45 on the shared 20 m south-polar grid.'
    },
    {
      step: 2,
      short: 'Faustini ROI',
      title: 'Select Faustini ROI (circle, radius about 18.22 km)',
      detail: 'Clip to the 1,043.35 km² Faustini crater study circle centred near 77.0° E / 87.3° S (2,608,279 ROI pixels).'
    },
    {
      step: 3,
      short: 'Valid mask',
      title: 'Keep valid pixels: mask = 128, all values finite (592,613)',
      detail: 'Retain only pixels with validity mask = 128 and finite LH, LV, elevation, slope, and roughness values.'
    },
    {
      step: 4,
      short: 'Build X & y',
      title: 'Build X (elevation, slope, roughness) and y (LH, LV)',
      detail: 'Construct 3 terrain predictors (X) and 2 independent radar backscatter targets (y_LH, y_LV); exclude PPR, NPD, incidence angle, and OHRC.'
    },
    {
      step: 5,
      short: 'Block split',
      title: 'Spatial block split (5 km blocks, 24 blocks: 19 train, 5 validation)',
      detail: 'Partition the ROI into 250 px (5 km) spatial blocks: 19 blocks (430,379 px pool, 150,000 sampled) for training and 5 held-out blocks (162,234 px) for validation.'
    },
    {
      step: 6,
      short: 'Train models',
      title: 'Train Random Forest and XGBoost, separately for LH and LV',
      detail: 'Fit 4 regressors (LH-RF, LH-XGB, LV-RF, LV-XGB) on the 150,000 sampled training pixels.'
    },
    {
      step: 7,
      short: 'Evaluate',
      title: 'Evaluate on held-out blocks (MAE, RMSE, R²)',
      detail: 'Score all 4 regressors on the 162,234 validation pixels across the 5 held-out spatial blocks.'
    },
    {
      step: 8,
      short: 'Select XGB',
      title: 'Choose XGBoost (better on both channels)',
      detail: 'Select XGBoost for both LH and LV based on lower MAE/RMSE, higher R², faster training (~2 s), and smaller model size (~3.7 MB).'
    },
    {
      step: 9,
      short: 'Residuals',
      title: 'Predict expected radar on validation pixels, residual = actual − predicted',
      detail: 'Compute terrain-expected backscatter and subtract from actual DFSAR sigma-zero on the 162,234 validation pixels.'
    },
    {
      step: 10,
      short: 'Robust Z',
      title: 'Robust Z-score per channel; flag |Z| ≥ 3',
      detail: 'Normalise each channel’s validation residuals via (Residual − median) / (1.4826 × MAD) and flag 3,805 unique anomalous pixels (2.35%).'
    },
    {
      step: 11,
      short: 'Export',
      title: 'Save maps, CSVs, models, metadata',
      detail: 'Write the 6-band GeoTIFF, 4 joblib regressors, 6 summary/prediction CSVs, metadata JSON, and README into model4_faustini/.'
    }
  ],

  spatialSplit: {
    validPool: 592613,
    trainPool: 430379,
    trainSampled: 150000,
    validationPixels: 162234,
    validationPct: 27.4,
    totalBlocks: 24,
    trainBlocks: 19,
    valBlocks: 5,
    blockPixels: 250,
    blockKm: 5
  },

  performance: [
    { channel: 'LH', model: 'RandomForest', MAE: 1.9430, RMSE: 2.6778, R2: 0.3255, train_s: 35.03, file_MB: 96.76 },
    { channel: 'LH', model: 'XGBoost',      MAE: 1.9150, RMSE: 2.6490, R2: 0.3399, train_s: 2.23,  file_MB: 3.69 },
    { channel: 'LV', model: 'RandomForest', MAE: 1.8507, RMSE: 2.5715, R2: 0.3626, train_s: 35.40, file_MB: 97.19 },
    { channel: 'LV', model: 'XGBoost',      MAE: 1.8274, RMSE: 2.5493, R2: 0.3735, train_s: 2.06,  file_MB: 3.63 }
  ],

  hyperparameters: {
    rf: [
      ['n_estimators', '100'],
      ['max_depth', '18'],
      ['min_samples_leaf', '5'],
      ['max_features', '1.0'],
      ['n_jobs', '-1'],
      ['random_state', '42']
    ],
    xgb: [
      ['n_estimators', '300'],
      ['max_depth', '8'],
      ['learning_rate', '0.05'],
      ['subsample', '0.8'],
      ['colsample_bytree', '1.0'],
      ['objective', 'reg:squarederror'],
      ['tree_method', 'hist'],
      ['n_jobs', '-1'],
      ['random_state', '42']
    ]
  },

  residuals: {
    validationTotal: 162234,
    uniqueFlagged: 3805,
    uniqueRatePct: 2.35,
    stats: [
      { channel: 'LH', mean: 0.4627, median: 0.4599, std: 2.6083 },
      { channel: 'LV', mean: 0.4695, median: 0.4327, std: 2.5057 }
    ],
    counts: {
      lh: 3139,
      lv: 3065,
      unique: 3805
    },
    overlap: {
      lhOnly: 740,
      both: 2399,
      lvOnly: 666
    },
    signs: [
      { channel: 'LH', positive: 2217, negative: 922 },
      { channel: 'LV', positive: 2363, negative: 702 }
    ]
  },

  featureImportance: [
    { feature: 'Roughness', lh: 0.7098, lv: 0.6993 },
    { feature: 'Elevation', lh: 0.2444, lv: 0.2472 },
    { feature: 'Slope',     lh: 0.0458, lv: 0.0536 }
  ],

  blocks: [
    { block_row: 4, block_col: 4, validation_pixels: 58842, LH_anomalies: 1356, LV_anomalies: 1431, unique_anomalies: 1536, rate_pct: 2.61, unreliable: false },
    { block_row: 5, block_col: 3, validation_pixels: 8359,  LH_anomalies: 666,  LV_anomalies: 740,  unique_anomalies: 891,  rate_pct: 10.66, unreliable: false },
    { block_row: 5, block_col: 1, validation_pixels: 52941, LH_anomalies: 531,  LV_anomalies: 512,  unique_anomalies: 698,  rate_pct: 1.32, unreliable: false },
    { block_row: 4, block_col: 1, validation_pixels: 42082, LH_anomalies: 577,  LV_anomalies: 377,  unique_anomalies: 671,  rate_pct: 1.59, unreliable: false },
    { block_row: 3, block_col: 1, validation_pixels: 10,    LH_anomalies: 9,    LV_anomalies: 5,    unique_anomalies: 9,    rate_pct: 90.00, unreliable: true }
  ],

  incidenceAngleGroups: [
    { label: '0-10°',  pixels: 14860, anomalous: 279,  rate_pct: 1.88 },
    { label: '10-15°', pixels: 34483, anomalous: 560,  rate_pct: 1.62 },
    { label: '15-20°', pixels: 65068, anomalous: 1069, rate_pct: 1.64 },
    { label: '20-25°', pixels: 46416, anomalous: 1852, rate_pct: 3.99 },
    { label: '25-35°', pixels: 1407,  anomalous: 45,   rate_pct: 3.20 }
  ],

  incidenceMean: {
    anomalous: 18.20,
    normal: 16.69
  },

  edgeDistanceZones: [
    { label: '0-1 km',  pixels: 570,    anomalous: 0,    rate_pct: 0.00 },
    { label: '1-3 km',  pixels: 12973,  anomalous: 48,   rate_pct: 0.37 },
    { label: '3-6 km',  pixels: 46582,  anomalous: 657,  rate_pct: 1.41 },
    { label: '>6 km',   pixels: 102109, anomalous: 3100, rate_pct: 3.04 }
  ],

  top20: [
    { rank: 1,  map_x_m: 80150, map_y_m: 11090, LH_residual: -24.586, LH_z: -12.092, LV_residual: -21.564, LV_z: -10.926 },
    { rank: 2,  map_x_m: 79530, map_y_m: 10970, LH_residual: -23.626, LH_z: -11.629, LV_residual: -23.501, LV_z: -11.888 },
    { rank: 3,  map_x_m: 85070, map_y_m: 15230, LH_residual:  24.133, LH_z:  11.429, LV_residual:  21.820, LV_z:  10.623 },
    { rank: 4,  map_x_m: 85070, map_y_m: 15250, LH_residual:  23.629, LH_z:  11.186, LV_residual:  22.425, LV_z:  10.924 },
    { rank: 5,  map_x_m: 77030, map_y_m: 10590, LH_residual: -20.972, LH_z: -10.347, LV_residual: -21.963, LV_z: -11.124 },
    { rank: 6,  map_x_m: 82150, map_y_m: 16350, LH_residual:  22.250, LH_z:  10.520, LV_residual:  22.737, LV_z:  11.079 },
    { rank: 7,  map_x_m: 82150, map_y_m: 16330, LH_residual:  21.433, LH_z:  10.126, LV_residual:  22.703, LV_z:  11.061 },
    { rank: 8,  map_x_m: 82530, map_y_m: 16450, LH_residual:  21.359, LH_z:  10.090, LV_residual:  21.956, LV_z:  10.690 },
    { rank: 9,  map_x_m: 82150, map_y_m: 16370, LH_residual:  21.042, LH_z:   9.937, LV_residual:  21.940, LV_z:  10.683 },
    { rank: 10, map_x_m: 82130, map_y_m: 16330, LH_residual:  20.273, LH_z:   9.566, LV_residual:  21.858, LV_z:  10.642 },
    { rank: 11, map_x_m: 83810, map_y_m: 11670, LH_residual: -21.501, LH_z: -10.603, LV_residual: -20.796, LV_z: -10.544 },
    { rank: 12, map_x_m: 82430, map_y_m: 16410, LH_residual:  21.677, LH_z:  10.244, LV_residual:  21.762, LV_z:  10.594 },
    { rank: 13, map_x_m: 82150, map_y_m: 16310, LH_residual:  20.360, LH_z:   9.608, LV_residual:  21.717, LV_z:  10.572 },
    { rank: 14, map_x_m: 82470, map_y_m: 16410, LH_residual:  21.463, LH_z:  10.140, LV_residual:  21.690, LV_z:  10.558 },
    { rank: 15, map_x_m: 82290, map_y_m: 16370, LH_residual:  21.535, LH_z:  10.175, LV_residual:  21.553, LV_z:  10.490 },
    { rank: 16, map_x_m: 82130, map_y_m: 16310, LH_residual:  20.137, LH_z:   9.500, LV_residual:  21.522, LV_z:  10.475 },
    { rank: 17, map_x_m: 81430, map_y_m: 11290, LH_residual: -21.157, LH_z: -10.437, LV_residual: -19.082, LV_z:  -9.693 },
    { rank: 18, map_x_m: 82490, map_y_m: 16390, LH_residual:  20.795, LH_z:   9.818, LV_residual:  21.328, LV_z:  10.379 },
    { rank: 19, map_x_m: 76730, map_y_m: 10570, LH_residual: -20.995, LH_z: -10.359, LV_residual: -19.997, LV_z: -10.147 },
    { rank: 20, map_x_m: 82250, map_y_m: 16370, LH_residual:  21.092, LH_z:   9.961, LV_residual:  21.285, LV_z:  10.357 }
  ],

  outputFiles: [
    { name: 'README.md', kind: 'doc', desc: 'Runbook and output inventory for the Model 4 Faustini anomaly attribution package.' },
    { name: 'model_metadata.json', kind: 'json', desc: 'Configuration, spatial block split counts, hyperparameters, and validation summary metadata.' },
    { name: 'LH_RF.joblib', kind: 'model', desc: 'Trained Random Forest baseline regressor for LH sigma-zero backscatter (96.76 MB).' },
    { name: 'LH_XGB.joblib', kind: 'model', desc: 'Selected XGBoost regressor for LH sigma-zero backscatter (3.69 MB).' },
    { name: 'LV_RF.joblib', kind: 'model', desc: 'Trained Random Forest baseline regressor for LV sigma-zero backscatter (97.19 MB).' },
    { name: 'LV_XGB.joblib', kind: 'model', desc: 'Selected XGBoost regressor for LV sigma-zero backscatter (3.63 MB).' },
    { name: 'faustini_radar_residual_anomaly_maps.tif', kind: 'raster', desc: '6-band float32 GeoTIFF (LH/LV residuals, robust Z-scores, and anomaly flags; nodata -9999; validation pixels only).' },
    { name: 'feature_importance.csv', kind: 'csv', desc: 'XGBoost feature importance scores for Roughness, Elevation, and Slope across LH and LV.' },
    { name: 'model_performance.csv', kind: 'csv', desc: 'Held-out block validation metrics (MAE, RMSE, R², training time, file size) for RF and XGBoost.' },
    { name: 'radar_anomaly_locations.csv', kind: 'csv', desc: 'Coordinates and channel flags for the 3,805 unique radar residual anomaly pixels in the validation set.' },
    { name: 'spatial_block_anomaly_summary.csv', kind: 'csv', desc: 'Pixel counts and LH/LV/unique anomaly totals for each of the 5 held-out spatial validation blocks.' },
    { name: 'top_20_anomalies.csv', kind: 'csv', desc: 'The 20 strongest radar residual anomalies ranked by robust Z-score magnitude.' },
    { name: 'validation_predictions.csv', kind: 'csv', desc: 'Per-pixel actual, predicted, residual, and robust Z-score records for the 162,234 validation pixels.' }
  ],

  geoTiffBands: [
    { band: 1, name: 'LH residual (dB)' },
    { band: 2, name: 'LV residual (dB)' },
    { band: 3, name: 'LH robust Z' },
    { band: 4, name: 'LV robust Z' },
    { band: 5, name: 'LH anomaly flag' },
    { band: 6, name: 'LV anomaly flag' }
  ],

  limitations: [
    'Does not detect water ice (no ground-truth ice labels exist in training or evaluation).',
    'Uses only three terrain features (elevation, slope, and 3×3 roughness).',
    'Validation R² of 0.34 (LH) and 0.37 (LV) means terrain explains only part of radar backscatter variance.',
    'Covers the Faustini crater ROI (1,043.35 km²) only.',
    'Relies on a single DFSAR acquisition (NCXS 8 Aug 2020), because the six 2025 NCXL scenes had no finite LH/LV pixels in this ROI.',
    'Anomalies are scored on the 162,234 validation pixels (5 held-out blocks) only, not the full ROI.',
    'Incidence angle is not a model input, even though anomaly rates rise at 20–25°.',
    'Radar residual anomalies can have multiple non-ice explanations including surface dielectric variation, sub-pixel roughness, geometry, or artefacts.'
  ],

  slides: [
    {
      id: 's0',
      code: 'S0',
      label: 'Overview',
      title: 'Terrain-Aware Radar Anomaly Attribution (TLRAA)',
      notes: 'Introduce Model 4 as a terrain-conditioning baseline for Chandrayaan-2 DFSAR at Faustini crater. Emphasise right away that TLRAA isolates radar residual anomalies that terrain alone cannot explain, not confirmed lunar water ice.'
    },
    {
      id: 's1',
      code: 'S1',
      label: 'Idea',
      title: 'The problem and the idea',
      notes: 'Raw radar backscatter is heavily shaped by topography, slope, and surface roughness, so a bright or dark pixel alone is ambiguous. By predicting expected LH and LV sigma-zero from DEM terrain features and subtracting that prediction, large residuals highlight unusual radar behaviour.'
    },
    {
      id: 's2',
      code: 'S2',
      label: 'Data',
      title: 'Study area and data',
      notes: 'Walk through the Faustini crater ROI (1,043.35 km² on a 20 m grid) and how 2,608,279 ROI pixels filter down to 592,613 strictly valid pixels with mask = 128 and finite features. Note that NCXL 2025 scenes lacked finite LH/LV pixels here, so Model 4 uses NCXS 8 Aug 2020 and keeps PPR, NPD, incidence angle, and OHRC out of training.'
    },
    {
      id: 's3',
      code: 'S3',
      label: 'Inputs / Outputs',
      title: 'Inputs and outputs of the model',
      notes: 'Show the strict boundary between the three DEM terrain inputs (Bands 43–45) and the two independent radar targets (Bands 37–38). Point out that four separate regressors are trained (LH-RF, LH-XGB, LV-RF, LV-XGB) while proxy ratios, incidence angle, and OHRC are excluded.'
    },
    {
      id: 's4',
      code: 'S4',
      label: 'Pipeline',
      title: 'Model flow',
      notes: 'Use the Play button or click individual nodes to trace the 11-step workflow from 20 m raster ingestion through 5 km spatial block splitting, model selection, residual calculation, and robust Z-score flagging. Every exported GeoTIFF and CSV comes directly from this pipeline.'
    },
    {
      id: 's5',
      code: 'S5',
      label: 'Validation',
      title: 'Spatial block validation',
      notes: 'Explain why random pixel splits leak spatial autocorrelation and why whole 5 km (250 px) blocks are held out instead. Highlight the 162,234 validation pixels across 5 held-out blocks, and explicitly flag block (3, 1) as having only 10 pixels.'
    },
    {
      id: 's6',
      code: 'S6',
      label: 'RF vs XGB',
      title: 'Model comparison: Random Forest vs XGBoost',
      notes: 'Toggle between LH, LV, and Both to show that XGBoost edges out Random Forest on MAE, RMSE, and R² while training roughly 16× faster (~2 s vs ~35 s) in a 3.7 MB file instead of ~97 MB. Stress that R² around 0.34–0.37 shows terrain explains only part of backscatter variation.'
    },
    {
      id: 's7',
      code: 'S7',
      label: 'Residuals',
      title: 'Residuals and anomaly detection',
      notes: 'Use the interactive calculator to show how Actual minus Predicted defines positive and negative residuals before robust Z-score scaling with 1.4826 × MAD. Emphasise that the 3,805 flagged pixels (2.35%) are out of the 162,234 validation pixels only, and that LH (3,139) and LV (3,065) overlap by 2,399 pixels.'
    },
    {
      id: 's8',
      code: 'S8',
      label: 'Drivers',
      title: 'What drives the predictions and where anomalies sit',
      notes: 'Roughness carries ~0.70 XGBoost feature importance for both channels, followed by elevation (~0.25) and slope (~0.05)—strictly model importance, not physical causation. Point out that anomaly rates climb to 3.99% at 20–25° incidence angle and 3.04% beyond 6 km from the ROI edge, indicating viewing geometry may influence flags.'
    },
    {
      id: 's9',
      code: 'S9',
      label: 'Top 20',
      title: 'Strongest anomalies',
      notes: 'Inspect the top 20 validation anomalies in both the coordinate scatter plot and sortable table—notice 12 of the 20 cluster tightly near (82,130–82,530 m, 16,310–16,450 m) with positive residuals, while 6 negative anomalies sit further south-west. Always screen tight clusters for data or geometry artefacts before treating them as candidates.'
    },
    {
      id: 's10',
      code: 'S10',
      label: 'Outputs & Limits',
      title: 'Outputs, Random Forest vs XGBoost comparison, and limitations',
      notes: 'Click any file in the model4_faustini/ tree to review the 13 delivered artefacts, including the 6-band float32 GeoTIFF restricted to validation pixels. Close by reinforcing the comparison verdict and the eight key limitations: Model 4 prioritises locations for investigation and does not confirm water ice.'
    }
  ]
};
