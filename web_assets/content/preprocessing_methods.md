# Preprocessing: what was done to the DFSAR data
1. **Source.** 42 original files = 7 acquisitions x (LH, LV, MA, IN, XML, CSV). All were copied with original names; size and MD5 of every file were checked against the PDS4 XML (42 of 42 matched).
2. **Valid pixels.** Valid where LH DN > 0 and LV DN > 0. MA mask: 0 invalid, 16 partial, 128 fully valid.
3. **Speckle filter.** Power = DN squared. A 5x5 validity-aware Lee filter in linear power, using one noise variance per acquisition and polarisation (10th percentile of local variance). Tiles are read with an 8 px halo so tile edges are filtered exactly. If the filter would lose a valid pixel the unfiltered power is used and counted.
4. **Calibration.** Sigma0 dB = 10*log10(filtered power) minus the calibration constant from each XML (70.308868). The run stops if the constant is missing.
5. **Proxies.** PPR = LV/LH power; NPD = (LH - LV)/(LH + LV). Incidence angle and MA are copied unchanged.
6. **Stack.** A 6-band GeoTIFF per acquisition (LH dB, LV dB, PPR, NPD, incidence, MA) in the Moon south-polar stereographic projection, in metres.
7. **Proxy label.** Valid = MA 128 and finite bands. Positive = valid and PPR above that acquisition's Otsu threshold.
8. **Patches.** 64x64 px (256 m at 4 m), stride 32, one global grid, kept if at least 75% of pixels are label-valid. NaN is preserved. Labels: -1 invalid, 0 negative, 1 positive. 117,425 L-band patches and 1,335 S-band patches.
9. **Geometry check.** Raster corner lat/lon compared with the XML: four L-band scenes agree (< 0.01 deg); two disagree by about 104 and 77 deg and are marked unverified; the S-band scene differs by 0.03 deg.
10. **Package.** 90 files, 42.4 GB, with manifests and a processing record per acquisition.
