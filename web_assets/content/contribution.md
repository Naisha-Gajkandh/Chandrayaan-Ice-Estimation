# Contribution (edit names and roles before presenting)
- Built a model-independent preprocessing package from 42 original DFSAR files: calibration, speckle filtering, proxy layers, patches, three-state labels, manifests, MD5 integrity.
- Found and fixed seven pipeline problems (per-tile noise estimate, biased sample, skipped patches, NaN treated as not-ice, no integrity check, silent calibration fallback, possible loss of valid pixels).
- Built and evaluated four model experiments with a leakage-aware acquisition split, then audited the results: corrected verdict logic, collapse detection, null tests, leave-one-scene-out, crater check, map calibration review.
- Reported the outcome honestly: a reproducible candidate-screening stage with an explicit evidence ladder, handed off to the downstream models as an uncertain prior.
