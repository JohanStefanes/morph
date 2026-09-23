# Evaluation: can Laya pick the card?

`bun eval/laya-intent.ts` (needs `uv run laya-run serve` in `../laya-mcp`) scores the keyword rules, Laya
alone and a hybrid on `intent_labelled.jsonl` and writes [RESULTS.md](RESULTS.md).
`bun eval/laya-intent.ts eval/intent_holdout.jsonl` prints the same report for the held-out set.

## What happened, in order (2026-09-23)

| Step | Set | Keyword rules | Laya alone | Hybrid (2-fold CV) |
| --- | --- | ---: | ---: | ---: |
| 1. First run, rules never saw these inputs | main (171) | 88.3% | 34.5% | 88.3% |
| 2. Rules fixed using the 20 misses from step 1 | main (171) | 98.8% ¹ | 34.5% | 98.8% ¹ |
| 3. New held-out set written after step 2 | held-out (57) | **87.7%** | 36.8% | 87.7% |
| 4. Rules fixed using the 7 misses from step 3 | held-out (57) | 100% ¹ | 36.8% | 100% ¹ |

¹ Tuned on the same inputs, so not a fair estimate. **The honest estimate for new phrasing is about 88%**
(steps 1 and 3). Every fix from steps 2 and 4 fixed a real rule gap (missing German colours, prices without
a verb, "ping me", Swiss domains …), so new inputs should do somewhat better than that.

## Conclusion

- Laya picks the right card about **35%** of the time with 20 options, in both sets.
- Letting Laya override the rules only when they're unsure never helped under cross-validation: it fixes
  about as many inputs as it breaks.
- Calibration (`laya-run calibrate … --name morph-intent`, see RESULTS.md) only rescales Laya's confidence.
  At a threshold where it is always right, it decides about 5% of inputs.

So the keyword rules pick the card, and Laya answers the narrow signal questions, where it was right
20 of 26 times. To try again with another model, rerun the script; the datasets stay the same.
