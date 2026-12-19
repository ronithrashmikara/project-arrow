import { useState } from 'react';
import { DraftExtractionResult, HumanConfirmationResponse } from '../types/ocr';
import { ocrApiClient } from '../services/api';
import type { OcrConfirmationService } from '../services/contracts';
import {
  buildConfirmationPayload,
  buildRejectionPayload,
  countFieldsNeedingReview,
  initReviewFieldValues,
  ReviewFieldValuesMap,
} from '../utils/ocrConfirmation';

interface UseOcrReviewOptions {
  draft: DraftExtractionResult;
  onConfirmed: (response: HumanConfirmationResponse) => void;
  confirmationService?: OcrConfirmationService;
}

/**
 * Manages Human-in-the-Loop field editing, amendment tracking,
 * strict ConfirmationGuard submission, and rejection workflow.
 */
export function useOcrReview({
  draft,
  onConfirmed,
  confirmationService = ocrApiClient,
}: UseOcrReviewOptions) {
  const [fieldValues, setFieldValues] = useState<ReviewFieldValuesMap>(() =>
    initReviewFieldValues(draft.fields),
  );
  const [reviewerId, setReviewerId] = useState<string>('usr_rep_sithum_003');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<boolean>(false);
  const [rejectionReason, setRejectionReason] = useState<string>('');

  const handleFieldChange = (fieldName: string, newValue: any) => {
    const original = draft.fields[fieldName]?.normalized_value ?? draft.fields[fieldName]?.raw_text;
    const isAmended = String(newValue) !== String(original);

    setFieldValues((prev) => ({
      ...prev,
      [fieldName]: {
        ...prev[fieldName],
        value: newValue,
        isAmended,
      },
    }));
  };

  const handleConfirm = async () => {
    if (!reviewerId.trim()) {
      setError('Please enter your name or staff ID before submitting.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const payload = buildConfirmationPayload(draft, fieldValues, reviewerId);

    try {
      const res = await confirmationService.confirmDraft(draft.document_id, payload);
      setSubmitting(false);
      onConfirmed(res);
    } catch (err: any) {
      setError(err.message || 'Could not submit your confirmation. Please try again.');
      setSubmitting(false);
    }
  };

  const handleReject = async () => {
    if (!rejectionReason.trim()) {
      setError('Please provide a reason for rejecting this bill.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const payload = buildRejectionPayload(draft.document_id, reviewerId, rejectionReason);

    try {
      const res = await confirmationService.confirmDraft(draft.document_id, payload);
      setSubmitting(false);
      onConfirmed(res);
    } catch (err: any) {
      setError(err.message || 'Failed to reject bill.');
      setSubmitting(false);
    }
  };

  const needsReviewCount = countFieldsNeedingReview(draft.fields);

  return {
    fieldValues,
    reviewerId,
    setReviewerId,
    submitting,
    error,
    rejecting,
    setRejecting,
    rejectionReason,
    setRejectionReason,
    needsReviewCount,
    handleFieldChange,
    handleConfirm,
    handleReject,
  };
}
