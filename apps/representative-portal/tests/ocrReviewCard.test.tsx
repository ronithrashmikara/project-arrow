import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OCRReviewCard } from '../src/components/OCRReviewCard';
import {
  buildOcrConfirmationPayload,
  canSubmitOcrConfirmation,
  canToggleOcrAttestation,
  createInitialOcrReviewState,
  getUnverifiedFlaggedCount,
  isAttestationValidForCurrentState,
  ocrReviewReducer,
  resolveEffectiveReviewState,
} from '../src/components/ocr/ocrReviewState';
import { DraftExtractionResult } from '../src/types/ocr';

function makeElectricityDraft(documentId: string): DraftExtractionResult {
  return {
    document_id: documentId,
    document_type: 'electricity_bill',
    status: 'pending_review',
    requires_human_confirmation: true,
    overall_confidence: 0.78,
    fields: {
      account_number: {
        field_name: 'account_number',
        raw_text: '8371201249',
        normalized_value: '8371201249',
        confidence: 0.98,
        is_low_confidence: false,
        needs_review: false,
        is_handwritten: false,
        engine: 'paddleocr',
      },
      units_kwh: {
        field_name: 'units_kwh',
        raw_text: '4210',
        normalized_value: '4210',
        unit: 'kWh',
        confidence: 0.62,
        is_low_confidence: true,
        needs_review: true,
        is_handwritten: true,
        engine: 'trocr',
        char_confidences: [
          { char: '4', confidence: 0.94, is_low_confidence: false },
          { char: '2', confidence: 0.91, is_low_confidence: false },
          { char: '1', confidence: 0.55, is_low_confidence: true },
          { char: '0', confidence: 0.68, is_low_confidence: true },
        ],
      },
    },
  };
}

function makeWaterDraft(documentId: string): DraftExtractionResult {
  return {
    document_id: documentId,
    document_type: 'water_bill',
    status: 'pending_review',
    requires_human_confirmation: true,
    overall_confidence: 0.71,
    fields: {
      account_number: {
        field_name: 'account_number',
        raw_text: '42/24/731/266/19',
        normalized_value: '42/24/731/266/19',
        confidence: 0.95,
        is_low_confidence: false,
        needs_review: false,
        is_handwritten: false,
        engine: 'paddleocr',
      },
      units_m3: {
        field_name: 'units_m3',
        raw_text: '25',
        normalized_value: '25',
        unit: 'm3',
        confidence: 0.64,
        is_low_confidence: true,
        needs_review: true,
        is_handwritten: false,
        engine: 'paddleocr',
      },
    },
  };
}

describe('OCRReviewCard — verification reset, attestation binding, document switching, and reviewer identity', () => {
  it('1. Edit then Revert restores original low-confidence OCR value AND clears verified flag (blocking confirmation)', () => {
    const draft = makeElectricityDraft('doc-elec-001');
    let state = createInitialOcrReviewState(draft, 'usr_auth_rep_01');

    // Initial state: flagged low-confidence field is unverified, confirmation blocked
    assert.equal(state.fieldValues.account_number.isVerified, true);
    assert.equal(state.fieldValues.units_kwh.isVerified, false);
    assert.equal(getUnverifiedFlaggedCount(state, draft), 1);
    assert.equal(canToggleOcrAttestation(state, draft), false);
    assert.equal(canSubmitOcrConfirmation(state, draft, false), false);

    // Edit the flagged field -> marked amended & verified, unverified count drops to 0
    state = ocrReviewReducer(state, {
      type: 'EDIT_FIELD',
      fieldName: 'units_kwh',
      newValue: '4280',
      draft,
    });
    assert.equal(state.fieldValues.units_kwh.value, '4280');
    assert.equal(state.fieldValues.units_kwh.isAmended, true);
    assert.equal(state.fieldValues.units_kwh.isVerified, true);
    assert.equal(getUnverifiedFlaggedCount(state, draft), 0);
    assert.equal(canToggleOcrAttestation(state, draft), true);

    // Attest -> confirmation enabled
    state = ocrReviewReducer(state, { type: 'SET_ATTESTATION', checked: true, draft });
    assert.equal(canSubmitOcrConfirmation(state, draft, false), true);

    // Click Revert -> restores original low-confidence value, CLEARS verified flag, CLEARS attestation, and BLOCKS confirmation
    state = ocrReviewReducer(state, {
      type: 'REVERT_FIELD',
      fieldName: 'units_kwh',
      draft,
    });
    assert.equal(state.fieldValues.units_kwh.value, '4210');
    assert.equal(state.fieldValues.units_kwh.isAmended, false);
    assert.equal(state.fieldValues.units_kwh.isVerified, false);
    assert.equal(getUnverifiedFlaggedCount(state, draft), 1);
    assert.equal(state.attestationChecked, false);
    assert.equal(canToggleOcrAttestation(state, draft), false);
    assert.equal(canSubmitOcrConfirmation(state, draft, false), false);
  });

  it('2. Editing a value, reverting a value, or changing reviewer identity immediately clears attestation', () => {
    const draft = makeElectricityDraft('doc-elec-002');
    let state = createInitialOcrReviewState(draft);

    // Enter explicit reviewer identity & verify flagged field
    state = ocrReviewReducer(state, { type: 'SET_REVIEWER_ID', reviewerId: 'rep_nadeesha' });
    state = ocrReviewReducer(state, { type: 'TOGGLE_FIELD_VERIFIED', fieldName: 'units_kwh' });
    state = ocrReviewReducer(state, { type: 'SET_ATTESTATION', checked: true, draft });
    assert.equal(state.attestationChecked, true);
    assert.equal(isAttestationValidForCurrentState(state, draft), true);
    assert.equal(canSubmitOcrConfirmation(state, draft, false), true);

    // (a) Editing ANY field value (even a high-confidence field) clears attestation immediately
    state = ocrReviewReducer(state, {
      type: 'EDIT_FIELD',
      fieldName: 'account_number',
      newValue: '8371201250',
      draft,
    });
    assert.equal(state.attestationChecked, false);
    assert.equal(isAttestationValidForCurrentState(state, draft), false);
    assert.equal(canSubmitOcrConfirmation(state, draft, false), false);

    // Re-attest, then (b) Reverting that high-confidence field clears attestation immediately
    state = ocrReviewReducer(state, { type: 'SET_ATTESTATION', checked: true, draft });
    assert.equal(canSubmitOcrConfirmation(state, draft, false), true);

    state = ocrReviewReducer(state, {
      type: 'REVERT_FIELD',
      fieldName: 'account_number',
      draft,
    });
    assert.equal(state.fieldValues.account_number.value, '8371201249');
    assert.equal(state.fieldValues.account_number.isVerified, true);
    assert.equal(state.attestationChecked, false);
    assert.equal(canSubmitOcrConfirmation(state, draft, false), false);

    // Re-attest, then (c) Changing reviewer identity clears attestation immediately
    state = ocrReviewReducer(state, { type: 'SET_ATTESTATION', checked: true, draft });
    assert.equal(canSubmitOcrConfirmation(state, draft, false), true);

    state = ocrReviewReducer(state, { type: 'SET_REVIEWER_ID', reviewerId: 'rep_kasun' });
    assert.equal(state.reviewerId, 'rep_kasun');
    assert.equal(state.attestationChecked, false);
    assert.equal(isAttestationValidForCurrentState(state, draft), false);
    assert.equal(canSubmitOcrConfirmation(state, draft, false), false);

    // Re-attesting under the new reviewer re-enables confirmation with accurate payload
    state = ocrReviewReducer(state, { type: 'SET_ATTESTATION', checked: true, draft });
    assert.equal(canSubmitOcrConfirmation(state, draft, false), true);
    const payload = buildOcrConfirmationPayload(state, draft);
    assert.equal(payload.reviewer_id, 'rep_kasun');
    assert.equal(payload.confirmed_fields.units_kwh.confirmed_value, '4210');
    assert.equal(payload.confirmed_fields.account_number.confirmed_value, '8371201249');
  });

  it('3. Switching documents without remounting resets values, verification flags, attestation, and unauthenticated reviewer', () => {
    const draftA = makeElectricityDraft('doc-aaa-001');
    const draftB = makeWaterDraft('doc-bbb-002');

    // Mutate Document A thoroughly (edits, verified flags, reviewer, rejection text, attestation)
    let stateA = createInitialOcrReviewState(draftA);
    stateA = ocrReviewReducer(stateA, { type: 'SET_REVIEWER_ID', reviewerId: 'rep_nadeesha' });
    stateA = ocrReviewReducer(stateA, {
      type: 'EDIT_FIELD',
      fieldName: 'units_kwh',
      newValue: '5100',
      draft: draftA,
    });
    stateA = ocrReviewReducer(stateA, { type: 'SET_ATTESTATION', checked: true, draft: draftA });
    stateA = ocrReviewReducer(stateA, { type: 'SET_REJECTING', rejecting: true });
    stateA = ocrReviewReducer(stateA, { type: 'SET_REJECTION_REASON', reason: 'Blurry corner' });
    assert.equal(canSubmitOcrConfirmation(stateA, draftA, false), true);

    // Synchronous guard before effect flush (when parent swaps draft prop without remounting)
    const syncSwitched = resolveEffectiveReviewState(stateA, draftB);
    assert.equal(syncSwitched.documentId, 'doc-bbb-002');
    assert.deepEqual(Object.keys(syncSwitched.fieldValues).sort(), ['account_number', 'units_m3']);
    assert.equal(syncSwitched.fieldValues.units_m3.value, '25');
    assert.equal(syncSwitched.fieldValues.units_m3.isAmended, false);
    assert.equal(syncSwitched.fieldValues.units_m3.isVerified, false);
    assert.equal(syncSwitched.attestationChecked, false);
    assert.equal(syncSwitched.attestedSnapshot, null);
    assert.equal(syncSwitched.reviewerId, '');
    assert.equal(syncSwitched.rejecting, false);
    assert.equal(syncSwitched.rejectionReason, '');
    assert.equal(canSubmitOcrConfirmation(syncSwitched, draftB, false), false);

    // Reducer RESET_FOR_DRAFT commit also resets cleanly with zero carry-over
    const resetB = ocrReviewReducer(stateA, {
      type: 'RESET_FOR_DRAFT',
      draft: draftB,
    });
    assert.deepEqual(resetB, syncSwitched);

    // When authenticatedReviewerId IS provided, switching documents preserves only auth binding (still clears values/flags/attestation)
    const resetAuthB = ocrReviewReducer(stateA, {
      type: 'RESET_FOR_DRAFT',
      draft: draftB,
      authenticatedReviewerId: 'auth_mgr_07',
    });
    assert.equal(resetAuthB.documentId, 'doc-bbb-002');
    assert.equal(resetAuthB.reviewerId, 'auth_mgr_07');
    assert.equal(resetAuthB.isReviewerAuthBound, true);
    assert.equal(resetAuthB.fieldValues.units_m3.isVerified, false);
    assert.equal(resetAuthB.attestationChecked, false);
    assert.equal(canSubmitOcrConfirmation(resetAuthB, draftB, false), false);
  });

  it('4. Removes hardcoded prefilled reviewer identity, blocks attestation until entered, and binds authenticated user when provided', () => {
    const draft = makeElectricityDraft('doc-elec-004');

    // Without authenticated reviewer -> empty string, never hardcoded 'usr_rep_sithum_003'
    let unauthState = createInitialOcrReviewState(draft);
    assert.equal(unauthState.reviewerId, '');
    assert.equal(unauthState.isReviewerAuthBound, false);

    // Even after verifying all flagged fields, empty reviewer blocks attestation & submission
    unauthState = ocrReviewReducer(unauthState, { type: 'MARK_ALL_VERIFIED' });
    assert.equal(canToggleOcrAttestation(unauthState, draft), false);
    unauthState = ocrReviewReducer(unauthState, {
      type: 'SET_ATTESTATION',
      checked: true,
      draft,
    });
    assert.equal(unauthState.attestationChecked, false);
    assert.equal(canSubmitOcrConfirmation(unauthState, draft, false), false);

    // Server-rendered OCRReviewCard markup without auth has empty value="" and zero hardcoded dev IDs
    const unauthHtml = renderToStaticMarkup(
      React.createElement(OCRReviewCard, {
        draft,
        onConfirmed: () => {},
        onCancel: () => {},
      }),
    );
    assert.equal(unauthHtml.includes('usr_rep_sithum_003'), false);
    assert.equal(unauthHtml.includes('usr_rep_anonymous'), false);
    assert.match(unauthHtml, /id="ocr-reviewer-id"[^>]*value=""/);
    assert.match(unauthHtml, /type="checkbox"[^>]*disabled=""/);

    // With authenticatedReviewerId -> bound & read-only, cannot be spoofed via SET_REVIEWER_ID
    let authState = createInitialOcrReviewState(draft, 'usr_auth_manager_42');
    assert.equal(authState.reviewerId, 'usr_auth_manager_42');
    assert.equal(authState.isReviewerAuthBound, true);

    authState = ocrReviewReducer(authState, {
      type: 'SET_REVIEWER_ID',
      reviewerId: 'spoofed_other_user',
    });
    assert.equal(authState.reviewerId, 'usr_auth_manager_42');

    const authHtml = renderToStaticMarkup(
      React.createElement(OCRReviewCard, {
        draft,
        authenticatedReviewerId: 'usr_auth_manager_42',
        onConfirmed: () => {},
        onCancel: () => {},
      }),
    );
    assert.match(authHtml, /Reviewer Identity \(Authenticated\):/);
    assert.match(authHtml, /id="ocr-reviewer-id"[^>]*value="usr_auth_manager_42"/);
    assert.match(authHtml, /id="ocr-reviewer-id"[^>]*readonly=""/);
  });
});
