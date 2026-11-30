# Model 1: what was done
**Split by acquisition.** Train: 20250919 and the three 20251106 scenes. Validation: 20251016. Test: 20251003. The S-band scene is excluded. No scene appears in two splits.

**Four experiments.** (1) emulate-pixel: a residual U-Net (2.2 M parameters) that sees the exact decision margin, a pipeline sanity check. (2) blind-region: the same network seeing only scene-relative LH and incidence. (3) gbm-pixel and (4) gbm-region: gradient-boosted trees on 13 LH-context features (scene-relative LH, incidence, 3/7/13 px mean, standard deviation and deviation, gradient, valid fraction).

**Training details.** Class-balanced sampling by patch positive fraction, flip augmentation, exponential moving average of weights, mixed precision, wall-clock budget. Evaluation ignores the outer 6 px of every patch. Metrics: average precision against prevalence, with a bootstrap interval; a calibration table was fitted on the validation scene.

**Integrity analysis (second notebook).** Corrected verdicts with a collapse check; a label-shuffle test; a stronger null test (label rebuilt from LH and an unrelated LV); leave-one-scene-out across six scenes with and without incidence; backscatter dependence; a floor-versus-surroundings check on Shackleton crater; and an inspection of the saved candidate map.

**What was found.** The pipeline works (emulation AP 0.9998). The blind network collapsed. The gradient-boosted model ranks proxy-positive pixels about 2.4 times better than chance across scenes, but the null test shows much of that is the arithmetic of the LV/LH ratio, the darkest 20% of LH pixels hold about 33% of proxy positives, and the Shackleton floor shows no enrichment (ratios 0.92, 0.94, 0.73, 0.81).
