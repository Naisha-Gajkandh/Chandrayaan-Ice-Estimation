# DFSAR Lunar Ice - Common Preprocessed Dataset

Chandrayaan-2 DFSAR (L-band NCXL x6, S-band NCXS x1), preprocessed once and shared by Models 1-4.
Nothing in this dataset is model-specific and **no train/validation/test split exists** - build your own.

## SCIENTIFIC LIMITATION - read first
The source product is amplitude-detected LH/LV (PDS4 L2 SRI). It has no phase / Stokes S2-S3, so true CPR and DOP
cannot be computed. PPR and NPD are PROXIES. The labels in lbl.npy are a per-acquisition Otsu split of PPR - proxy
labels, NOT confirmed ice. State this in any report that uses this data. The S-band scene (NCXS, 25 m) has a different
frequency and resolution than the L-band scenes (NCXL, 4 m); select them separately.

## Layout
    acquisitions/<acquisition_id>/
        source/          original LH, LV, MA, IN tifs (MD5-verified against the PDS4 XML)
        raw_metadata/    original XML and CSV, original filenames
        processed/stack.tif     6 bands: LH_sigma0_dB, LV_sigma0_dB, PPR_proxy, NPD_proxy, incidence_angle, MA_validity_mask
        patches/         img.npy  lbl.npy  ma.npy  patch_metadata.csv
        processing_record.json  every parameter and pixel count for this acquisition
    manifests/           acquisition_manifest.csv, patch_manifest.csv, source_integrity.csv, geometry_check.csv,
                         stack_band_definition.json, package_inventory.csv
    README.md

## Processing (identical for every acquisition)
1. valid pixel = LH DN > 0 and LV DN > 0 (DN == 0 is no-data; verified against the MA mask)
2. power = DN^2, Lee filter (5x5, validity-aware) in the linear power domain; one noise variance per acquisition/polarisation
3. sigma0_dB = 10*log10(filtered power) - calibration_constant   (constant read from each acquisition's own XML)
4. PPR = LV_power/LH_power, NPD = (LH_power-LV_power)/(LH_power+LV_power), from the filtered powers
5. incidence angle and MA mask copied unchanged
6. invalid pixels are NaN in bands 1-4; if the filter would have lost a valid pixel the unfiltered power is used instead

## Patches (64x64, stride 32, global grid, every patch with >= 75 % label-valid pixels is kept)
- img.npy  (N,64,64,5) float32  channels: LH_dB, LV_dB, PPR, NPD, incidence   NaN = unobserved (not filled)
- lbl.npy  (N,64,64)   int8     -1 invalid/unobserved, 0 valid proxy-negative, 1 valid proxy-positive
- ma.npy   (N,64,64)   uint8    MA mask values (0, 16, 128)
- patch_metadata.csv   row, col (top-left in stack.tif), centre x/y (m), centre lat/lon, valid_fraction,
                       positive_fraction, label_threshold_ppr
-1 and 0 are different things: exclude -1 pixels from any pixel-wise loss.
No sampling or class balancing was applied - choose patches with the metadata columns.

## Loading
    import numpy as np, pandas as pd, rasterio
    from rasterio.windows import Window
    acq = "ch2_sar_ncxl_20250919t055442925"
    root = "acquisitions/" + acq
    img = np.load(root + "/patches/img.npy", mmap_mode="r")
    lbl = np.load(root + "/patches/lbl.npy", mmap_mode="r")
    meta = pd.read_csv(root + "/patches/patch_metadata.csv")
    # any other crop or patch size, straight from the stack:
    with rasterio.open(root + "/processed/stack.tif") as src:
        r, c = int(meta.row[0]), int(meta.col[0])
        block = src.read(window=Window(c, r, 64, 64))     # (6, 64, 64)

## Acquisitions
- ch2_sar_ncxl_20250919t055442925  (NCXL, L-band, 4.000000 m, 17298 patches)
- ch2_sar_ncxl_20251003t123305739  (NCXL, L-band, 4.000000 m, 17896 patches)
- ch2_sar_ncxl_20251016t150420052  (NCXL, L-band, 4.000000 m, 18455 patches)
- ch2_sar_ncxl_20251106t161627207  (NCXL, L-band, 4.000000 m, 18506 patches)
- ch2_sar_ncxl_20251106t181422757  (NCXL, L-band, 4.000000 m, 22644 patches)
- ch2_sar_ncxl_20251106t201219233  (NCXL, L-band, 4.000000 m, 22626 patches)
- ch2_sar_ncxs_20200808t201154198  (NCXS, S-band, 25.000000 m, 1335 patches)
