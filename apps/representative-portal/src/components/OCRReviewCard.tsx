import React from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  FileCheck,
  Hash,
  Loader2,
  User,
} from 'lucide-react';
import {
  DraftExtractionResult,
  HumanConfirmationResponse,
} from '../types/ocr';
import type { OcrConfirmationService } from '../services/contracts';
import { useOcrReview } from '../hooks/useOcrReview';
import { ReviewFieldItem } from './review/ReviewFieldItem';

interface OCRReviewCardProps {
  draft: DraftExtractionResult;
  previewUrl?: string;
  onConfirmed: (response: HumanConfirmationResponse) => void;
  onCancel: () => void;
  confirmationService?: OcrConfirmationService;
}

export const OCRReviewCard: React.FC<OCRReviewCardProps> = ({
  draft,
  previewUrl,
  onConfirmed,
  onCancel,
  confirmationService,
}) => {
  const {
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
  } = useOcrReview({ draft, onConfirmed, confirmationService });

  return (
    <div className="bg-brand-forest-deep border border-brand-teal-mountain/50 rounded-2xl p-6 shadow-2xl space-y-6 relative overflow-hidden backdrop-blur-md">
      {/* Top Banner & Audit Notification */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-brand-teal-mountain/30 gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-brand-emerald-electric" />
            <h3 className="text-lg font-bold text-brand-white">
              Bill Review & Verification
            </h3>
            <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-brand-gold-sunset/20 border border-brand-gold-sunset/50 text-brand-gold-sunset">
              Pending Review
            </span>
          </div>
          <p className="text-xs text-brand-seaglass/70 mt-1">
            Please review and verify all figures below before submitting to Project Arrow.
          </p>
        </div>

        {/* Document ID / Evidence Hash */}
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-brand-midnight/80 border border-brand-teal-mountain/40 text-xs font-mono text-brand-seaglass/70">
          <Hash className="w-3.5 h-3.5 text-brand-emerald-fresh" />
          <span className="truncate max-w-[130px] sm:max-w-[200px]" title={draft.document_id}>
            {draft.document_id}
          </span>
        </div>
      </div>

      {/* Review Alert Pill if low-confidence digits exist */}
      {needsReviewCount > 0 ? (
        <div className="p-4 rounded-xl bg-brand-gold-sunset/10 border-2 border-brand-gold-sunset/60 flex items-start gap-3 shadow-glow-gold/20">
          <AlertTriangle className="w-5 h-5 text-brand-gold-sunset flex-shrink-0 mt-0.5" />
          <div className="text-xs">
            <span className="font-bold text-brand-gold-sunset uppercase tracking-wider block">
              Action Required: {needsReviewCount} field(s) need review
            </span>
            <p className="text-brand-seaglass/90 mt-0.5 leading-relaxed">
              Highlighted fields are handwritten or unclear. Please check the bill image and confirm the numbers below.
            </p>
          </div>
        </div>
      ) : (
        <div className="p-3 rounded-xl bg-brand-emerald-fresh/10 border border-brand-emerald-fresh/40 flex items-center gap-2 text-xs text-brand-emerald-mint">
          <CheckCircle2 className="w-4 h-4 text-brand-emerald-electric" />
          <span>All fields look clear and accurate. Please do a quick check before submitting.</span>
        </div>
      )}

      {/* Main Review Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Original Bill Preview */}
        {previewUrl && (
          <div className="lg:col-span-5 bg-brand-midnight/90 border border-brand-teal-mountain/50 rounded-xl p-3 flex flex-col items-center">
            <div className="w-full flex items-center justify-between pb-2 mb-2 border-b border-brand-teal-mountain/30 text-xs text-brand-seaglass/70">
              <span className="font-semibold text-brand-white">Uploaded Bill Image</span>
              <span className="text-[10px] text-brand-seaglass/50">Readability: {(draft.overall_confidence * 100).toFixed(1)}%</span>
            </div>
            <img
              src={previewUrl}
              alt="Bill for verification"
              className="max-h-96 w-auto object-contain rounded-lg shadow-md"
            />
          </div>
        )}

        {/* Right: Field Extraction & Editable Cards */}
        <div className={`${previewUrl ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-3`}>
          <div className="flex items-center justify-between text-xs text-brand-seaglass/60 px-1">
            <span>Bill Field</span>
            <span>Source & Accuracy</span>
          </div>

          <div className="space-y-3 max-h-[480px] overflow-y-auto pr-1">
            {Object.entries(draft.fields).map(([name, field]) => (
              <ReviewFieldItem
                key={name}
                name={name}
                field={field}
                currentVal={fieldValues[name]?.value ?? ''}
                isAmended={fieldValues[name]?.isAmended ?? false}
                onChange={handleFieldChange}
              />
            ))}
          </div>

          {/* Reviewer Sign-Off Credentials */}
          <div className="p-3.5 rounded-xl bg-brand-forest-shadow/30 border border-brand-teal-mountain/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <User className="w-4 h-4 text-brand-emerald-fresh" />
              <span className="text-brand-seaglass font-medium">Verified By:</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={reviewerId}
                onChange={(e) => setReviewerId(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-brand-midnight border border-brand-teal-mountain text-xs font-mono text-brand-white focus:outline-none focus:border-brand-emerald-electric"
                placeholder="Your name or staff ID"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Reject Modal / Inline Drawer */}
      {rejecting && (
        <div className="p-4 rounded-xl bg-brand-forest-shadow border border-brand-copper-warm/50 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-brand-gold-sunset">Reason for Bill Rejection</span>
            <button
              type="button"
              onClick={() => setRejecting(false)}
              className="text-xs text-brand-seaglass/60 hover:text-brand-white"
            >
              Cancel
            </button>
          </div>
          <textarea
            value={rejectionReason}
            onChange={(e) => setRejectionReason(e.target.value)}
            rows={2}
            className="w-full px-3 py-2 rounded-lg bg-brand-midnight text-xs text-brand-white border border-brand-teal-mountain focus:outline-none focus:border-brand-copper-warm"
            placeholder="e.g. Illegible faded thermal print, duplicate bill, or blurred meter dial..."
          />
          <button
            type="button"
            onClick={handleReject}
            disabled={submitting}
            className="px-4 py-2 rounded-lg bg-brand-copper-warm text-brand-white text-xs font-semibold hover:bg-brand-copper-warm/80 transition-colors"
          >
            {submitting ? 'Rejecting...' : 'Confirm Rejection'}
          </button>
        </div>
      )}

      {/* Error Notice */}
      {error && (
        <div className="p-3 rounded-xl bg-brand-copper-warm/15 border border-brand-copper-warm/40 text-brand-gold-sunset text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          {error}
        </div>
      )}

      {/* Bottom Footer Actions */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-brand-teal-mountain/40">
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-brand-teal-mountain/60 text-xs font-medium text-brand-seaglass hover:text-brand-white hover:bg-brand-forest-shadow transition-colors"
          >
            Discard Draft
          </button>
          {!rejecting && (
            <button
              type="button"
              onClick={() => setRejecting(true)}
              disabled={submitting}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-brand-copper-warm/40 text-xs font-medium text-brand-gold-sunset hover:bg-brand-copper-warm/10 transition-colors"
            >
              Reject Bill
            </button>
          )}
        </div>

        {/* Primary CTA: Electric Emerald Confirm Button */}
        <button
          type="button"
          onClick={handleConfirm}
          disabled={submitting}
          className="w-full sm:w-auto flex items-center justify-center gap-2 px-8 py-3 rounded-xl bg-brand-emerald-electric text-brand-midnight text-sm font-bold tracking-wide hover:bg-brand-emerald-fresh transition-all shadow-glow-emerald disabled:opacity-50"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Verifying & Signing...</span>
            </>
          ) : (
            <>
              <FileCheck className="w-4 h-4" />
              <span>Confirm & Submit to Ledger</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
