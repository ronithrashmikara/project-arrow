# OCR to Smart Classifier handoff (proposed integration)

## Status

Nadeera's Admin classifier provides a single-line and bounded batch endpoint.
No code or branch owned by Sithum has been changed. This document describes
the adapter contract to review jointly; the OCR service is not yet connected.

## Observed upstream payload (Sithum branch 0fe276f)

`apps/representative-portal/src/types/ocr.ts` defines DraftExtractionResult:
document_id, document_type, fields, status, overall_confidence,
requires_human_confirmation and low_confidence_fields. Each ExtractedField
has raw_text, normalized_value, unit, confidence, needs_review and
is_low_confidence. HumanConfirmationResponse has status, is_verified and
verified_fields. These fields are not proof of a finalized GHG inventory.

## Mapping to classifier

| Upstream evidence | Classifier input |
|---|---|
| Document ID + stable activity line key | line_id (opaque unique reference, max 100 chars) |
| Human-reviewed activity description | description (English, max 500 chars) |
| Physical unit of the activity | activity_unit (not LKR or invoice total) |
| Confirmed reporting period/date | reporting_date (YYYY-MM-DD) |
| Missing confirmation, draft, low-confidence or review-required field | ocr_needs_review = true |

Use actual expenditure/consumption descriptions, not entire bill text:
one activity per line. Review and normalize physical units to the approved
GHG unit vocabulary, e.g. kWh, MJ, kg, tonne, litre. Never invent quantity,
date, fuel type or a conversion between litres and energy without an
appropriate source-backed density/calorific value. Rejected records should
not enter the workflow. The model does not interpret bill photos; OCR does.

For the OCR document types electricity_bill, water_bill, lpg_receipt and
generator_fuel, use the document type only as context alongside actual
confirmed activity text. A generic expense or meter reading may be ambiguous.
Do not label every generator expense as diesel consumption.

## Protocol

1. Authenticate with the Representative's own bearer token from the agreed
   shared Supabase project. Never reuse an Admin token.
2. POST /classifier/predict-batch with 1–25 items (distinct line_id).
3. For each output, retain line_id, model_version, suggested category,
   confidence and candidate factor code/version/source. Use null category
   or no factor as a manual review state, not a zero-emissions result.
4. Human confirms activity, reporting date, factor and scope. AI output is
   advisory only. Call POST /ghg/calculate with confirmed quantity, unit,
   factor code/version and date. Store the returned trace with the
   authorized reporting record in the shared data layer.
5. The team must enforce tenant ownership and confirmed submission status at
   persistence. Classifier endpoint does not store bill evidence, quantities,
   hotel identifiers or tenant activity.

## Integration acceptance cases

- Reviewed synthetic CEB 100 kWh, 2023 reporting date, appropriate approved
  SLSEA factor: electricity candidate; 42.42 kg CO2e CO2 contribution after
  confirmation.
- Unreviewed OCR fuel line: no accepted category or factor.
- Duplicate line_id or >25 lines: HTTP 422.
- Missing token: 401. Representative authenticated: allowed. Admin without
  MFA: 403. Other non-admin roles: 403.
- Mixed invoice or maintenance expense: manual review.
- Draft or expired factor: not returned.
- End-to-end: actual capture -> reviewed OCR -> classification -> confirmed
  factor -> GHG -> shared authorized activity -> verifier -> owner report.

The first seven cases are covered by independent module tests or synthetic
testing; the last requires the team and shared data. The present OCR
confirmation flag is an input hint, not a security authorization proof.
