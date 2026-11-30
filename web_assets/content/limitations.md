# Limitations (read before using any value)
- **Amplitude-only data.** True CPR and DOP need phase information. PPR and NPD are proxies, and the labels are proxy labels, not confirmed ice.
- **The label is computed from the inputs.** A model that sees the decision margin reaches AP 0.9998; high scores therefore show only that the rule was learned.
- **Null test.** A label rebuilt from LH and an unrelated LV was at least as predictable as the real label (skill 0.49 vs 0.35): the learned signal is largely the ratio's denominator effect.
- **Scores are not probabilities.** Mean stored score 34.9% against a true proxy rate of 18.3%; about 70% of pixels exceed 20%; zone scores sit on a flat plateau, so zones should not be ranked by score.
- **DOP band.** In the test scene PPR above the threshold forces |NPD| above 0.227, so the rule can never satisfy |NPD| < 0.13.
- **Georeference.** Two L-band scenes have unverified corner coordinates; lat/lon and overlays are hidden for them.
- **Coverage.** Only the 20251003 scene has a model map. Crater coordinates are approximate.
- **Independent evidence.** None used except the Shackleton comparison, which found no enrichment.
