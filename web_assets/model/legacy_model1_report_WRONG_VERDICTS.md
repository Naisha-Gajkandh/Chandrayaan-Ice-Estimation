# Model 1 - run report

Experiments: emulate-pixel, blind-region, gbm-pixel, gbm-region | split by acquisition date: {'train': ['20250919', '20251106'], 'val': ['20251016'], 'test': ['20251003']}

Data audit: 91 passed, 1 warnings, 0 failed. Self-tests: 22 passed.

**Georeference unverified** for: 20251016t150420052, 20251106t161627207, 20200808t201154198. Lat/lon and map overlays for these scenes must not be used until resolved.

## Test results (held-out acquisition, proxy labels)

| experiment    | subset          |   patches |   positive_rate |     AP | AP_CI95     |   lift_vs_random |   per_pixel_baseline_AP |     F1 |    IoU |   precision |   recall |      ECE |
|:--------------|:----------------|----------:|----------------:|-------:|:------------|-----------------:|------------------------:|-------:|-------:|------------:|---------:|---------:|
| emulate-pixel | all             |      8000 |          0.1826 | 0.9998 | 1.000-1.000 |              5.5 |                  0.3114 | 0.988  | 0.9763 |      0.9768 |   0.9994 |   0.0044 |
| emulate-pixel | non-overlapping |      6978 |          0.1837 | 0.9998 | 1.000-1.000 |              5.4 |                  0.3049 | 0.988  | 0.9763 |      0.9768 |   0.9994 | nan      |
| blind-region  | all             |      8000 |          0.1703 | 0.1895 | 0.185-0.193 |              1.1 |                  0.1433 | 0.2908 | 0.1702 |      0.1703 |   0.997  |   0.3218 |
| blind-region  | non-overlapping |      6978 |          0.1868 | 0.2089 | 0.205-0.214 |              1.1 |                  0.159  | 0.3147 | 0.1867 |      0.1868 |   0.9969 | nan      |
| gbm-pixel     | all             |      8000 |          0.1826 | 0.468  | 0.465-0.470 |              2.6 |                  0.3114 | 0.4297 | 0.2736 |      0.2941 |   0.7974 |   0.1657 |
| gbm-pixel     | non-overlapping |      6978 |          0.1837 | 0.4634 | 0.461-0.466 |              2.5 |                  0.3049 | 0.431  | 0.2747 |      0.297  |   0.7852 | nan      |
| gbm-region    | all             |      8000 |          0.1703 | 0.1712 | 0.167-0.174 |              1   |                  0.1433 | 0.2847 | 0.166  |      0.1672 |   0.9578 |   0.3315 |
| gbm-region    | non-overlapping |      6978 |          0.1868 | 0.1887 | 0.185-0.193 |              1   |                  0.159  | 0.3079 | 0.182  |      0.1835 |   0.9559 | nan      |

- emulate-pixel [all]: rule re-implemented (pipeline sanity check passed)
- emulate-pixel [non-overlapping]: rule re-implemented (pipeline sanity check passed)
- blind-region [all]: spatial context adds signal beyond the per-pixel LH+incidence baseline
- blind-region [non-overlapping]: spatial context adds signal beyond the per-pixel LH+incidence baseline
- gbm-pixel [all]: spatial context adds signal beyond the per-pixel LH+incidence baseline
- gbm-pixel [non-overlapping]: spatial context adds signal beyond the per-pixel LH+incidence baseline
- gbm-region [all]: spatial context adds signal beyond the per-pixel LH+incidence baseline
- gbm-region [non-overlapping]: spatial context adds signal beyond the per-pixel LH+incidence baseline

Scene maps use: **gbm-pixel**.

## What may be claimed
- A leakage-aware, imbalance-aware, fully audited proxy-candidate detector; metrics are against PROXY labels.
- 'emulate' only shows the rule can be re-implemented. 'blind' shows whether LH backscatter + geometry (+ context) predict the proxy beyond a per-pixel baseline.
- NOT: that the model detects water ice (no independent labels), or that PPR/NPD are CPR/DOP.