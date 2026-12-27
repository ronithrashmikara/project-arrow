import {
  DraftExtractionResult,
  ExtractedField,
  HumanConfirmationRequest,
} from '../../types/ocr';

export interface EditableFieldState {
  value: string;
  isAmended: boolean;
  isVerified: boolean;
  notes?: string;
}

export interface OcrReviewState {
  documentId: string;
  fieldValues: Record<string, EditableFieldState>;
  reviewerId: string;
  isReviewerAuthBound: boolean;
  attestationChecked: boolean;
  attestedSnapshot: string | null;
  rejecting: boolean;
  rejectionReason: string;
  error: string | null;
}

export type OcrReviewAction =
  | {
      type: 'RESET_FOR_DRAFT';
      draft: DraftExtractionResult;
      authenticatedReviewerId?: string | null;
    }
  | {
      type: 'SYNC_AUTH_REVIEWER';
      authenticatedReviewerId?: string | null;
    }
  | {
      type: 'EDIT_FIELD';
      fieldName: string;
      newValue: string;
      draft: DraftExtractionResult;
    }
  | {
      type: 'REVERT_FIELD';
      fieldName: string;
      draft: DraftExtractionResult;
    }
  | {
      type: 'TOGGLE_FIELD_VERIFIED';
      fieldName: string;
    }
  | {
      type: 'MARK_ALL_VERIFIED';
    }
  | {
      type: 'SET_REVIEWER_ID';
      reviewerId: string;
    }
  | {
      type: 'SET_ATTESTATION';
      checked: boolean;
      draft: DraftExtractionResult;
    }
  | {
      type: 'SET_REJECTING';
      rejecting: boolean;
    }
  | {
      type: 'SET_REJECTION_REASON';
      reason: string;
    }
  | {
      type: 'SET_ERROR';
      error: string | null;
    };

/** Returns true when a field requires explicit human verification before submission. */
export function isDraftFieldFlagged(field?: ExtractedField | null): boolean {
  if (!field) return false;
  return Boolean(
    field.needs_review ||
      field.is_low_confidence ||
      field.confidence < 0.85 ||
      field.char_confidences?.some((cc) => cc.is_low_confidence),
  );
}

/** Extract the original OCR string value for a draft field. */
export function getOriginalFieldValue(field?: ExtractedField | null): string {
  return String(field?.normalized_value ?? field?.raw_text ?? '');
}

/** Build the initial per-field review map for an incoming OCR draft. */
export function buildInitialFieldValues(
  draft: DraftExtractionResult,
): Record<string, EditableFieldState> {
  const initial: Record<string, EditableFieldState> = {};
  Object.entries(draft.fields).forEach(([key, field]) => {
    const flagged = isDraftFieldFlagged(field);
    initial[key] = {
      value: getOriginalFieldValue(field),
      isAmended: false,
      isVerified: !flagged,
    };
  });
  return initial;
}

/** Deterministic snapshot binding attestation to exact document, reviewer, and reviewed values. */
export function computeAttestationSnapshot(
  documentId: string,
  reviewerId: string,
  fieldValues: Record<string, EditableFieldState>,
): string {
  const sortedEntries = Object.keys(fieldValues)
    .sort()
    .map((key) => [key, fieldValues[key]?.value ?? ''] as const);
  return JSON.stringify({
    documentId,
    reviewerId: reviewerId.trim(),
    values: sortedEntries,
  });
}

/** Initialize clean state for a draft (no hardcoded fallback reviewer identity). */
export function createInitialOcrReviewState(
  draft: DraftExtractionResult,
  authenticatedReviewerId?: string | null,
): OcrReviewState {
  const normalizedAuth = authenticatedReviewerId?.trim() || '';
  return {
    documentId: draft.document_id,
    fieldValues: buildInitialFieldValues(draft),
    reviewerId: normalizedAuth,
    isReviewerAuthBound: normalizedAuth.length > 0,
    attestationChecked: false,
    attestedSnapshot: null,
    rejecting: false,
    rejectionReason: '',
    error: null,
  };
}

/** Synchronously resolve state for the current draft even before effects flush on prop switch. */
export function resolveEffectiveReviewState(
  state: OcrReviewState,
  draft: DraftExtractionResult,
  authenticatedReviewerId?: string | null,
): OcrReviewState {
  if (state.documentId !== draft.document_id) {
    return createInitialOcrReviewState(draft, authenticatedReviewerId);
  }
  return state;
}

export function getFlaggedFieldNames(draft: DraftExtractionResult): string[] {
  return Object.entries(draft.fields)
    .filter(([, field]) => isDraftFieldFlagged(field))
    .map(([name]) => name);
}

export function getUnverifiedFlaggedCount(
  state: OcrReviewState,
  draft: DraftExtractionResult,
): number {
  return getFlaggedFieldNames(draft).filter((name) => !state.fieldValues[name]?.isVerified).length;
}

/** Attestation can only be checked once reviewer identity is provided and all flagged fields are verified. */
export function canToggleOcrAttestation(
  state: OcrReviewState,
  draft: DraftExtractionResult,
): boolean {
  return (
    state.documentId === draft.document_id &&
    state.reviewerId.trim().length > 0 &&
    getUnverifiedFlaggedCount(state, draft) === 0
  );
}

/** True ONLY when attestation is checked AND matches the exact current document, reviewer, and values. */
export function isAttestationValidForCurrentState(
  state: OcrReviewState,
  draft: DraftExtractionResult,
): boolean {
  if (!state.attestationChecked || !state.attestedSnapshot) {
    return false;
  }
  const expected = computeAttestationSnapshot(
    draft.document_id,
    state.reviewerId,
    state.fieldValues,
  );
  return state.attestedSnapshot === expected;
}

export function canSubmitOcrConfirmation(
  state: OcrReviewState,
  draft: DraftExtractionResult,
  submitting: boolean,
): boolean {
  return (
    !submitting &&
    state.documentId === draft.document_id &&
    state.reviewerId.trim().length > 0 &&
    getUnverifiedFlaggedCount(state, draft) === 0 &&
    isAttestationValidForCurrentState(state, draft)
  );
}

/** Build the ConfirmationGuard-compatible payload including every draft field with non-null confirmed_value. */
export function buildOcrConfirmationPayload(
  state: OcrReviewState,
  draft: DraftExtractionResult,
): HumanConfirmationRequest {
  const confirmedFields: HumanConfirmationRequest['confirmed_fields'] = {};
  Object.keys(draft.fields).forEach((name) => {
    const data = state.fieldValues[name];
    confirmedFields[name] = {
      confirmed_value: data?.value ?? '',
      is_amended: Boolean(data?.isAmended),
      notes: data?.notes,
    };
  });

  const hasAmendments = Object.keys(draft.fields).some(
    (name) => Boolean(state.fieldValues[name]?.isAmended),
  );

  return {
    document_id: draft.document_id,
    action: hasAmendments ? 'amended' : 'approved',
    reviewer_id: state.reviewerId.trim(),
    confirmed_fields: confirmedFields,
  };
}

/** Pure state reducer enforcing verification resets, attestation invalidation, and document isolation. */
export function ocrReviewReducer(
  state: OcrReviewState,
  action: OcrReviewAction,
): OcrReviewState {
  switch (action.type) {
    case 'RESET_FOR_DRAFT':
      return createInitialOcrReviewState(action.draft, action.authenticatedReviewerId);

    case 'SYNC_AUTH_REVIEWER': {
      const normalizedAuth = action.authenticatedReviewerId?.trim() || '';
      const nextBound = normalizedAuth.length > 0;
      if (nextBound) {
        if (state.isReviewerAuthBound && state.reviewerId === normalizedAuth) {
          return state;
        }
        return {
          ...state,
          reviewerId: normalizedAuth,
          isReviewerAuthBound: true,
          attestationChecked: false,
          attestedSnapshot: null,
        };
      }
      if (state.isReviewerAuthBound) {
        return {
          ...state,
          reviewerId: '',
          isReviewerAuthBound: false,
          attestationChecked: false,
          attestedSnapshot: null,
        };
      }
      return state;
    }

    case 'EDIT_FIELD': {
      const field = action.draft.fields[action.fieldName];
      const original = getOriginalFieldValue(field);
      const prevField = state.fieldValues[action.fieldName];
      const isAmended = action.newValue !== original;
      const valueChanged = prevField?.value !== action.newValue;

      return {
        ...state,
        fieldValues: {
          ...state.fieldValues,
          [action.fieldName]: {
            ...prevField,
            value: action.newValue,
            isAmended,
            // Editing a field counts as explicit human inspection of the newly entered value
            isVerified: true,
          },
        },
        // Any value change invalidates prior attestation
        attestationChecked: valueChanged ? false : state.attestationChecked,
        attestedSnapshot: valueChanged ? null : state.attestedSnapshot,
        error: null,
      };
    }

    case 'REVERT_FIELD': {
      const field = action.draft.fields[action.fieldName];
      const original = getOriginalFieldValue(field);
      const flagged = isDraftFieldFlagged(field);
      const prevField = state.fieldValues[action.fieldName];

      return {
        ...state,
        fieldValues: {
          ...state.fieldValues,
          [action.fieldName]: {
            ...prevField,
            value: original,
            isAmended: false,
            // Restoring an unverified low-confidence OCR value clears its verified flag
            isVerified: !flagged,
          },
        },
        // Reverting a value always invalidates prior attestation
        attestationChecked: false,
        attestedSnapshot: null,
        error: null,
      };
    }

    case 'TOGGLE_FIELD_VERIFIED': {
      const prevField = state.fieldValues[action.fieldName];
      const nextVerified = !prevField?.isVerified;
      return {
        ...state,
        fieldValues: {
          ...state.fieldValues,
          [action.fieldName]: {
            ...prevField,
            value: prevField?.value ?? '',
            isAmended: Boolean(prevField?.isAmended),
            isVerified: nextVerified,
          },
        },
        // Un-verifying any field invalidates attestation
        attestationChecked: nextVerified ? state.attestationChecked : false,
        attestedSnapshot: nextVerified ? state.attestedSnapshot : null,
        error: null,
      };
    }

    case 'MARK_ALL_VERIFIED': {
      const nextFields: Record<string, EditableFieldState> = {};
      Object.keys(state.fieldValues).forEach((key) => {
        nextFields[key] = { ...state.fieldValues[key], isVerified: true };
      });
      return {
        ...state,
        fieldValues: nextFields,
        error: null,
      };
    }

    case 'SET_REVIEWER_ID': {
      if (state.isReviewerAuthBound) {
        return state;
      }
      if (action.reviewerId === state.reviewerId) {
        return state;
      }
      return {
        ...state,
        reviewerId: action.reviewerId,
        // Changing reviewer identity always invalidates prior attestation
        attestationChecked: false,
        attestedSnapshot: null,
        error: null,
      };
    }

    case 'SET_ATTESTATION': {
      if (!action.checked) {
        return {
          ...state,
          attestationChecked: false,
          attestedSnapshot: null,
        };
      }
      if (!canToggleOcrAttestation(state, action.draft)) {
        return {
          ...state,
          attestationChecked: false,
          attestedSnapshot: null,
        };
      }
      return {
        ...state,
        attestationChecked: true,
        attestedSnapshot: computeAttestationSnapshot(
          action.draft.document_id,
          state.reviewerId,
          state.fieldValues,
        ),
        error: null,
      };
    }

    case 'SET_REJECTING':
      return {
        ...state,
        rejecting: action.rejecting,
        error: null,
      };

    case 'SET_REJECTION_REASON':
      return {
        ...state,
        rejectionReason: action.reason,
        error: null,
      };

    case 'SET_ERROR':
      return {
        ...state,
        error: action.error,
      };

    default:
      return state;
  }
}
