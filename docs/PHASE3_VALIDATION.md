# Phase 3 - independent GHG and classifier validation

Date: 2026-12-11. Baseline GHG/classifier code at 96b1efc; local working tree also contains separate Phase 1/2 and UI changes. Python packages: scikit-learn 1.8.0, Pydantic 2.13.4. Tests below ran without a database; no operational factor was approved, inserted or modified.

## Observed results

| Suite | Actual |
|---|---|
| test_ghg_service.py | 8/8 passed |
| test_ttvc_regression.py | 3/3 passed |
| test_classifier.py | 10/10 passed |
| test_reference_catalog.py | 3/3 passed |
| Total | 24/24 passed |

GHG checks include activity conversion, approved lookup requirement (fake repository), factor date/version trace, mass conversion, zero/negative and incompatible unit handling. TTVC tests use selected workbook-derived formulas across scopes 1–3 and a separate laundry example; the specified relative-error tolerance is 1%. This does not validate the complete original workbook or production annual inventory. See GHG_VALIDATION.md.

## Model evidence

Output of python -m app.classifier.evaluate:
- Synthetic regression holdout top-1: 40/40 (100%).
- Accepted category suggestions: 34/40 (85% coverage).
- Correct among accepted: 34/34. Six abstained.
- Top-1 macro precision, recall and F1: 1.000 each on this fixture (four samples per class, ten categories).
- Development challenge: 11/11 review-required cases withheld, 8/9 noisy activity cases correctly accepted, zero wrong accepted noisy cases.

The holdout was inspected in earlier development. It is synthetic, not an independently collected real-world test; model scores are uncalibrated. The challenge is not an independent test. Even when the category is accepted, human confirmation of the factor and activity is mandatory. Collect consented, de-identified real English/Sinhala/Tamil bill lines, use human labels and a receipt/hotel-grouped independent split, evaluate per-class errors, abstention and calibration before field deployment. No real-bill accuracy claim.

## Factor source recheck

SLSEA Energy Balance 2022 Table 9.1 and Energy Balance 2023 Table 9.1 were checked against the historical catalog:
- 2019: 0.5625; 2020: 0.5309; 2021: 0.4357; 2022: 0.4173; 2023: 0.4242 kg CO2/kWh.
- These are historical AEF values, not combined-margin factors, and represent CO2 only. Valid only for the respective reporting year in the existing catalog. Do not extrapolate.
- 100 kWh in 2023 x 0.4242 gives 42.42 kg CO2 contribution if the correct historical factor is approved after review.
- No verified 2024+ AEF was established in this recheck; no new value added.
- Existing stationary IPCC and LPG mass arithmetic regression tests passed; source applicability, current methodological choice and local Scope 3 values still require review.

Official sources:
https://energy.gov.lk/images/energy-balance/energy-balance-2022.pdf#page=118
https://www.energy.gov.lk/images/energy-balance/energy-balance-2023.pdf#page=116

## Reproduce on Windows (backend folder)

```powershell
python -m unittest discover -s tests -p test_ghg_service.py -v
python -m unittest discover -s tests -p test_ttvc_regression.py -v
python -m unittest discover -s tests -p test_classifier.py -v
python -m unittest discover -s tests -p test_reference_catalog.py -v
python -m app.classifier.evaluate
```

## Pending local browser and joint acceptance

Phase 1 RLS lab, Phase 2 full API/DB tests, local browser/login, actual database factor selection, shared OCR/verification/reporting flow, official recent grid/local Scope 3 sourcing, real-world ML evaluation, and production sign-off remain separate. Do not report these as passed until observed. No source or application behavior was changed by this validation-only documentation patch.
