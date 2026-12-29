import { DraftExtractionResult, HumanConfirmationResponse } from '../../types/ocr';

export interface ReviewBacklogItem {
  draft: DraftExtractionResult;
  previewUrl: string;
  fileName?: string;
  queuedBillId?: string;
  receivedAt: string;
}

export interface ReviewWorkflowState {
  activeDraft: DraftExtractionResult | null;
  activePreviewUrl: string;
  reviewBacklog: ReviewBacklogItem[];
  confirmedResult: HumanConfirmationResponse | null;
}

export function createInitialReviewWorkflowState(): ReviewWorkflowState {
  return {
    activeDraft: null,
    activePreviewUrl: '',
    reviewBacklog: [],
    confirmedResult: null,
  };
}

/**
 * Pure functional state update when a background-synced bill produces an OCR draft:
 * - If another draft is already being reviewed (`activeDraft !== null`), NEVER overwrite it;
 *   append the newly synced draft to `reviewBacklog` (deduplicated by `document_id`).
 * - If the confirmation screen is open (`confirmedResult !== null`), keep it intact and
 *   append the newly synced draft to `reviewBacklog`.
 * - Only when no draft or confirmation screen is active, promote the synced draft to `activeDraft`.
 */
export function enqueueSyncedDraft(
  state: ReviewWorkflowState,
  item: ReviewBacklogItem,
): ReviewWorkflowState {
  const incomingId = item.draft.document_id;

  // Deduplicate against currently active draft
  if (state.activeDraft && state.activeDraft.document_id === incomingId) {
    return state;
  }

  // Deduplicate against existing backlog items
  if (state.reviewBacklog.some((entry) => entry.draft.document_id === incomingId)) {
    return state;
  }

  // Never interrupt an active draft review or confirmation summary screen
  if (state.activeDraft || state.confirmedResult) {
    return {
      ...state,
      reviewBacklog: [...state.reviewBacklog, item],
    };
  }

  return {
    ...state,
    activeDraft: item.draft,
    activePreviewUrl: item.previewUrl,
  };
}

/** Open a specific draft for active review (e.g. from BillCapture, QueueDrawer, or backlog). */
export function openDraftForReview(
  state: ReviewWorkflowState,
  draft: DraftExtractionResult,
  previewUrl: string,
): ReviewWorkflowState {
  return {
    ...state,
    activeDraft: draft,
    activePreviewUrl: previewUrl,
    confirmedResult: null,
    reviewBacklog: state.reviewBacklog.filter(
      (entry) => entry.draft.document_id !== draft.document_id,
    ),
  };
}

/** Pop the next item from `reviewBacklog` into `activeDraft` for review. */
export function openNextBacklogDraft(state: ReviewWorkflowState): ReviewWorkflowState {
  if (state.reviewBacklog.length === 0) {
    return state;
  }
  const [next, ...rest] = state.reviewBacklog;
  return {
    ...state,
    activeDraft: next.draft,
    activePreviewUrl: next.previewUrl,
    confirmedResult: null,
    reviewBacklog: rest,
  };
}

/** Remove an item from `reviewBacklog` without affecting `activeDraft`. */
export function dismissBacklogDraft(
  state: ReviewWorkflowState,
  documentId: string,
): ReviewWorkflowState {
  return {
    ...state,
    reviewBacklog: state.reviewBacklog.filter(
      (entry) => entry.draft.document_id !== documentId,
    ),
  };
}

/** Transition after the active draft is confirmed or rejected. Keeps remaining backlog items ready. */
export function completeActiveDraft(
  state: ReviewWorkflowState,
  response: HumanConfirmationResponse,
): ReviewWorkflowState {
  return {
    ...state,
    activeDraft: null,
    activePreviewUrl: '',
    confirmedResult: response,
    reviewBacklog: state.reviewBacklog.filter(
      (entry) => entry.draft.document_id !== response.document_id,
    ),
  };
}

/** Return to capture screen while preserving any unread items in `reviewBacklog`. */
export function clearActiveReview(state: ReviewWorkflowState): ReviewWorkflowState {
  return {
    ...state,
    activeDraft: null,
    activePreviewUrl: '',
    confirmedResult: null,
  };
}
