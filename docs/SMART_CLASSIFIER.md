# Smart Classifier (v2 prototype)

## Goal

Suggest an emission activity category from English bill/item text. A separate
deterministic matcher retrieves only approved, reporting-date-valid factors
of the right category, scope, and compatible unit. It keeps the latest valid
version per code. A unique compatible factor may be suggested, but **human
confirmation is mandatory**. Broad Scope 3 categories do not receive an
automatic factor choice. Known stationary-fuel defaults require stationary
context and are withheld for explicit vehicle/transport descriptions. These
checks are conservative heuristics and do not establish actual applicability.

The UI calls the existing GHG endpoint only after factor confirmation. It
does not persist an activity, approve factors, or bypass review. The
representative role may call POST /classifier/predict; the Admin UI retains
MFA and all existing access protections.

## Model and dataset

- 216 manually authored, synthetic, English descriptions; 21 per emission class and 27 unknown examples (V1: 150 total).
- Nine emission categories: electricity, diesel, petrol, LPG, kerosene,
  food, waste, laundry, water. Tenth class: unknown/non-emission item.
- TF-IDF word unigrams/bigrams and character n-grams (3–5), combined by
  FeatureUnion. Character features help retain partial spelling signals.
- Multiclass LogisticRegression (C=12, random_state=42, max_iter=1000),
  scikit-learn 1.8.0. Model trains on first use and is cached in-process;
  no untrusted serialized model is loaded.
- Model output includes top 3 probability scores, top label and margin
  (top minus second). Confidence threshold 0.55 and margin threshold 0.15.
  These are conservative prototype heuristics, **not calibrated** probabilities.
- Always require review, including a result above the threshold.

## Synthetic held-out evaluation

Training examples: `backend/app/classifier/training_examples.csv`.
Separate authored holdout: `backend/tests/fixtures/classifier_holdout.csv`
(40 rows; 4 per class). Holdout is not used for fitting.

Measured in the local development execution environment:

- Top-1 accuracy including unknown: 40/40 (100%).
- 34 of 40 accepted category suggestions (85% coverage).
- 34/34 accepted suggestions correct on this controlled fixture.
- Six abstained: four unknowns and two low-confidence known descriptions.

The fixture was previously inspected during V1; V2 uses it as a regression set, not an independent blind test. The distinction matters: this is a small synthetic fixture with related
vocabulary. It is not real-world accuracy, calibrated confidence or
independent production validation. Collect consented, de-identified actual
bill-line descriptions labeled by humans; split by source/receipt/hotel to
avoid leakage; evaluate per-class precision/recall/F1, confusion matrix,
abstention, out-of-domain text and OCR noise, and calibrate on a separate
validation set. No claim is made about Sinhala/Tamil or real photographed
bills yet.

## API

POST /classifier/predict (authorized Admin or Representative):

    {"description":"CEB electricity monthly bill","activity_unit":"kWh",
     "reporting_date":"2023-06-01"}

Returns category or null, suggested_category, confidence, margin, alternatives,
potential scope, factor_candidates, suggested_factor (possibly null),
model_version, review_required, and reason. It returns no private hotel data.
The caller needs an appropriate approved factor in the library for the date.

The date is required when selecting historical year-specific factors; the
default is today. Unit conversion uses the GHG engine, not AI. For example,
100 kWh with the approved historical SLSEA 2023 factor produces 42.42 kg CO2e
(CO2 contribution only). Where source coverage or lifecycle boundary is
incomplete, a human must review. Never replace unavailable factors with
fabricated defaults.

## Tests and viva

From backend:

    python -m unittest discover -s tests -p test_classifier.py -v
    python -m app.classifier.evaluate

The unit test checks synthetic holdout, abstention, date/version filtering,
approved status, dimension compatibility, scope, ambiguity, and stationary
versus mobile context. CI adds role matrix and browser prediction/confirmation
tests. Start a controlled demo, choose an appropriate test factor, predict,
inspect alternatives/source, then explicitly confirm and calculate.

Explain to the lecturer: TF-IDF turns descriptions into numeric features;
logistic regression learns category weights from labeled examples; the model
predicts a category, never an emission factor amount. Factor matching is a
separate business rule; GHG calculation remains deterministic. Dependency
injection permits substituting the predictor or factor reader in tests.


## V2 hardening and batch API

V2 adds synthetic spelling variants and hard-negative examples. Independent
review rules reject explicit mixed categories, maintenance/equipment
expenditure and non-readable English descriptions regardless of model
confidence. The 20-row development challenge was inspected during development:
11/11 review-required examples withheld, 8/9 noisy known activity examples
correctly accepted, 1 abstained and 0 wrongly accepted. This is a tested
regression challenge, not real-world accuracy.

POST /classifier/predict-batch accepts 1–25 items per request, each with a
unique line_id. The same Admin AAL2 / Representative authorization rules
apply. The approved factor library is read once per batch. Example:

    {
      "items": [
        {"line_id":"bill-001:units", "description":"CEB electricity monthly bill",
         "activity_unit":"kWh", "reporting_date":"2023-06-01", "ocr_needs_review":false},
        {"line_id":"bill-002:quantity", "description":"diesel backup generator",
         "activity_unit":"MJ", "reporting_date":"2026-12-01", "ocr_needs_review":true}
      ]
    }

Results retain the input line_id and order. The second line receives no
category acceptance or factor candidates even if its top model score is high.
The OCR hint only makes the classifier more conservative; false does not
constitute verified evidence. All output still requires human review.
No document or bill record is persisted by this API.
