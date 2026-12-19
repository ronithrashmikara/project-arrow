import {
  DraftExtractionResult,
  ExtractedField,
  HumanConfirmationRequest,
} from '../types/ocr';

export const CONFIDENCE_REVIEW_THRESHOLD = 0.85;

export interface EditableFieldState {
  value: any;
  isAmended: boolean;
  notes?: string;
}

export type ReviewFieldValuesMap = Record<string, EditableFieldState>;

/**
 * Initialize editable review fields from a draft.
 * Preserves ConfirmationGuard compatibility: every draft field is initialized
 * with a non-null value (blank SMS fields normalize `null` -> `""`).
 */
export function initReviewFieldValues(
  fields: Record<string, ExtractedField>,
): ReviewFieldValuesMap {
  const initial: ReviewFieldValuesMap = {};
  Object.entries(fields).forEach(([key, field]) => {
    initial[key] = {
      value: field.normalized_value ?? field.raw_text ?? '',
      isAmended: false,
    };
  });
  return initial;
}

/** Determine whether an extracted field must be highlighted for human verification. */
export function isFieldLowConfidence(field: ExtractedField): boolean {
  return (
    field.needs_review ||
    field.is_low_confidence ||
    field.confidence < CONFIDENCE_REVIEW_THRESHOLD
  );
}

/** Count how many draft fields require human review. */
export function countFieldsNeedingReview(
  fields: Record<string, ExtractedField>,
): number {
  return Object.values(fields).filter(isFieldLowConfidence).length;
}

/**
 * Build a strict ConfirmationGuard-compatible approval/amendment payload.
 * Guarantees every draft field is explicitly present with a non-null `confirmed_value`.
 */
export function buildConfirmationPayload(
  draft: DraftExtractionResult,
  fieldValues: ReviewFieldValuesMap,
  reviewerId: string,
): HumanConfirmationRequest {
  const confirmedFields: HumanConfirmationRequest['confirmed_fields'] = {};

  Object.entries(fieldValues).forEach(([name, data]) => {
    confirmedFields[name] = {
      confirmed_value: data.value ?? '',
      is_amended: data.isAmended,
      notes: data.notes,
    };
  });

  // Safety guarantee: ensure no draft key is ever omitted from confirmed_fields
  Object.entries(draft.fields).forEach(([name, field]) => {
    if (!(name in confirmedFields)) {
      confirmedFields[name] = {
        confirmed_value: field.normalized_value ?? field.raw_text ?? '',
        is_amended: false,
      };
    }
  });

  return {
    document_id: draft.document_id,
    action: Object.values(fieldValues).some((f) => f.isAmended) ? 'amended' : 'approved',
    reviewer_id: reviewerId.trim(),
    confirmed_fields: confirmedFields,
  };
}

/** Build a rejection payload for an illegible, duplicate, or invalid draft. */
export function buildRejectionPayload(
  documentId: string,
  reviewerId: string,
  rejectionReason: string,
): HumanConfirmationRequest {
  return {
    document_id: documentId,
    action: 'rejected',
    reviewer_id: reviewerId.trim() || 'usr_rep_anonymous',
    rejection_reason: rejectionReason.trim(),
    confirmed_fields: {},
  };
}
