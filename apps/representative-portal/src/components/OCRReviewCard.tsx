import React, { useState, useMemo } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  Edit3,
  CheckCircle2,
  FileCheck,
  Cpu,
  PenTool,
  Hash,
  Loader2,
  User,
  RotateCcw,
  Check,
} from 'lucide-react';
import {
  DraftExtractionResult,
  HumanConfirmationRequest,
  HumanConfirmationResponse,
} from '../types/ocr';
import { confirmDraft } from '../services/api';

interface OCRReviewCardProps {
  draft: DraftExtractionResult;
  previewUrl?: string;
  onConfirmed: (response: HumanConfirmationResponse) => void;
  onCancel: () => void;
}

interface EditableFieldState {
  value: string;
  isAmended: boolean;
  isVerified: boolean;
  notes?: string;
}

export const OCRReviewCard: React.FC<OCRReviewCardProps> = ({
  draft,
  previewUrl,
  onConfirmed,
  onCancel,
}) => {
  // Store editable values and explicit review state for every extracted draft field
  const [fieldValues, setFieldValues] = useState<Record<string, EditableFieldState>>(() => {
    const initial: Record<string, EditableFieldState> = {};
    Object.entries(draft.fields).forEach(([key, field]) => {
      const initialVal = field.normalized_value ?? field.raw_text ?? '';
      const flagged =
        field.needs_review ||
        field.is_low_confidence ||
        field.confidence < 0.85 ||
        Boolean(field.char_confidences?.some((cc) => cc.is_low_confidence));
      initial[key] = {
        value: String(initialVal),
        isAmended: false,
        isVerified: !flagged,
      };
    });
    return initial;
  });

  const [reviewerId, setReviewerId] = useState<string>('usr_rep_sithum_003');
  const [attestationChecked, setAttestationChecked] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<boolean>(false);
  const [rejectionReason, setRejectionReason] = useState<string>('');

  const flaggedFieldNames = useMemo(() => {
    return Object.entries(draft.fields)
      .filter(
        ([, f]) =>
          f.needs_review ||
          f.is_low_confidence ||
          f.confidence < 0.85 ||
          Boolean(f.char_confidences?.some((cc) => cc.is_low_confidence)),
      )
      .map(([name]) => name);
  }, [draft.fields]);

  const unverifiedFlaggedCount = useMemo(() => {
    return flaggedFieldNames.filter((name) => !fieldValues[name]?.isVerified).length;
  }, [flaggedFieldNames, fieldValues]);

  const canSubmitConfirmation =
    !submitting &&
    reviewerId.trim().length > 0 &&
    unverifiedFlaggedCount === 0 &&
    attestationChecked;

  const handleFieldChange = (fieldName: string, newValue: string) => {
    const original = String(
      draft.fields[fieldName]?.normalized_value ?? draft.fields[fieldName]?.raw_text ?? '',
    );
    const isAmended = newValue !== original;

    setFieldValues((prev) => ({
      ...prev,
      [fieldName]: {
        ...prev[fieldName],
        value: newValue,
        isAmended,
        // Editing a flagged field counts as explicit human inspection
        isVerified: true,
      },
    }));
  };

  const handleRevertField = (fieldName: string) => {
    const original = String(
      draft.fields[fieldName]?.normalized_value ?? draft.fields[fieldName]?.raw_text ?? '',
    );
    setFieldValues((prev) => ({
      ...prev,
      [fieldName]: {
        ...prev[fieldName],
        value: original,
        isAmended: false,
      },
    }));
  };

  const toggleFieldVerified = (fieldName: string) => {
    setFieldValues((prev) => ({
      ...prev,
      [fieldName]: {
        ...prev[fieldName],
        isVerified: !prev[fieldName]?.isVerified,
      },
    }));
  };

  const handleMarkAllVerified = () => {
    setFieldValues((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((key) => {
        next[key] = { ...next[key], isVerified: true };
      });
      return next;
    });
  };

  const handleConfirm = async () => {
    if (!reviewerId.trim()) {
      setError('Reviewer ID is required before confirming this bill.');
      return;
    }

    if (unverifiedFlaggedCount > 0) {
      setError(
        `Please review and mark the ${unverifiedFlaggedCount} highlighted field(s) as verified before submitting.`,
      );
      return;
    }

    if (!attestationChecked) {
      setError('Please tick the confirmation checkbox to verify all bill figures before submitting.');
      return;
    }

    setSubmitting(true);
    setError(null);

    // Strictly preserve ConfirmationGuard payload: include every draft field with non-null confirmed_value
    const confirmedFields: HumanConfirmationRequest['confirmed_fields'] = {};
    Object.keys(draft.fields).forEach((name) => {
      const data = fieldValues[name];
      confirmedFields[name] = {
        confirmed_value: data?.value ?? '',
        is_amended: Boolean(data?.isAmended),
        notes: data?.notes,
      };
    });

    const payload: HumanConfirmationRequest = {
      document_id: draft.document_id,
      action: Object.values(fieldValues).some((f) => f.isAmended) ? 'amended' : 'approved',
      reviewer_id: reviewerId.trim(),
      confirmed_fields: confirmedFields,
    };

    try {
      const res = await confirmDraft(draft.document_id, payload);
      setSubmitting(false);
      onConfirmed(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to submit confirmation to backend.');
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

    const payload: HumanConfirmationRequest = {
      document_id: draft.document_id,
      action: 'rejected',
      reviewer_id: reviewerId.trim() || 'usr_rep_anonymous',
      rejection_reason: rejectionReason.trim(),
      confirmed_fields: {},
    };

    try {
      const res = await confirmDraft(draft.document_id, payload);
      setSubmitting(false);
      onConfirmed(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to reject bill.');
      setSubmitting(false);
    }
  };

  const needsReviewCount = flaggedFieldNames.length;

  return (
    <div className="bg-brand-forest-deep border border-brand-teal-mountain/50 rounded-2xl p-6 shadow-2xl space-y-6 relative overflow-hidden backdrop-blur-md">
      {/* Top Banner & Audit Notification */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-brand-teal-mountain/30 gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <ShieldCheck className="w-5 h-5 text-brand-emerald-electric" />
            <h3 className="text-lg font-bold text-brand-white">
              Bill Review & Verification
            </h3>
            <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-brand-gold-sunset/20 border border-brand-gold-sunset/50 text-brand-gold-sunset">
              Pending Review
            </span>
          </div>
          <p className="text-xs text-brand-seaglass/70 mt-1">
            Verify all extracted figures against the bill image before submitting to Confirmed Ledger History.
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
        <div className="p-4 rounded-xl bg-brand-gold-sunset/10 border-2 border-brand-gold-sunset/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-glow-gold/20">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-brand-gold-sunset flex-shrink-0 mt-0.5" />
            <div className="text-xs">
              <span className="font-bold text-brand-gold-sunset uppercase tracking-wider block">
                Action Required: {needsReviewCount} field(s) need review
                {unverifiedFlaggedCount > 0
                  ? ` (${unverifiedFlaggedCount} remaining)`
                  : ' — All reviewed'}
              </span>
              <p className="text-brand-seaglass/90 mt-0.5 leading-relaxed">
                Highlighted fields contain handwriting or fell below the <strong>85% confidence threshold</strong>. Inspect the bill image, correct any digit if needed, and mark each highlighted field verified.
              </p>
            </div>
          </div>

          {unverifiedFlaggedCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllVerified}
              className="self-start sm:self-center flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-gold-sunset/20 border border-brand-gold-sunset text-brand-gold-sunset text-xs font-semibold hover:bg-brand-gold-sunset/30 transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Mark All Verified</span>
            </button>
          )}
        </div>
      ) : (
        <div className="p-3 rounded-xl bg-brand-emerald-fresh/10 border border-brand-emerald-fresh/40 flex items-center gap-2 text-xs text-brand-emerald-mint">
          <CheckCircle2 className="w-4 h-4 text-brand-emerald-electric" />
          <span>All fields passed the 85% confidence threshold. Perform a final visual check before confirming.</span>
        </div>
      )}

      {/* Backend Quality Warnings if returned */}
      {draft.quality_assessment?.warnings && draft.quality_assessment.warnings.length > 0 && (
        <div className="p-3 rounded-xl bg-brand-copper-warm/15 border border-brand-copper-warm/50 text-xs text-brand-gold-sunset flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Image Quality Advisory: </span>
            <span>{draft.quality_assessment.warnings.join(' • ')}</span>
          </div>
        </div>
      )}

      {/* Main Review Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Uploaded Bill Preview */}
        {previewUrl && (
          <div className="lg:col-span-5 bg-brand-midnight/90 border border-brand-teal-mountain/50 rounded-xl p-3 flex flex-col items-center">
            <div className="w-full flex items-center justify-between pb-2 mb-2 border-b border-brand-teal-mountain/30 text-xs text-brand-seaglass/70">
              <span className="font-semibold text-brand-white">Uploaded Bill Image</span>
              <span className="text-[10px] text-brand-seaglass/60">
                Readability: {(draft.overall_confidence * 100).toFixed(1)}%
              </span>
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
            <span>Source & Confidence</span>
          </div>

          <div className="space-y-3 max-h-[480px] overflow-y-auto pr-1">
            {Object.entries(draft.fields).map(([name, field]) => {
              const fieldState = fieldValues[name];
              const currentVal = fieldState?.value ?? '';
              const isAmended = fieldState?.isAmended ?? false;
              const isVerified = fieldState?.isVerified ?? false;
              const flaggedDigitsCount =
                field.char_confidences?.filter((cc) => cc.is_low_confidence).length ?? 0;
              const isLowConf =
                field.needs_review ||
                field.is_low_confidence ||
                field.confidence < 0.85 ||
                flaggedDigitsCount > 0;
              const showCharBreakdown =
                Boolean(field.char_confidences && field.char_confidences.length > 0) &&
                (isLowConf || flaggedDigitsCount > 0);

              return (
                <div
                  key={name}
                  className={`p-3.5 rounded-xl transition-all relative ${
                    isLowConf && !isVerified
                      ? 'bg-brand-forest-shadow/90 border-2 border-brand-gold-sunset shadow-glow-gold/15'
                      : isLowConf && isVerified
                        ? 'bg-brand-forest-shadow/75 border-2 border-brand-copper-warm/70'
                        : 'bg-brand-forest-shadow/50 border border-brand-teal-mountain/50 hover:border-brand-teal-misty'
                  }`}
                >
                  {/* Field Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-semibold text-brand-white capitalize">
                        {name.replace(/_/g, ' ')}
                      </span>
                      {field.unit && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-brand-teal-atmospheric/80 text-brand-seaglass font-mono">
                          {field.unit}
                        </span>
                      )}
                      {isAmended && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-brand-emerald-fresh/20 text-brand-emerald-mint font-semibold">
                          Edited
                        </span>
                      )}
                    </div>

                    {/* Confidence & Badges */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {field.is_handwritten && (
                        <span className="flex items-center gap-1 text-[10px] text-brand-gold-sunset/90 px-1.5 py-0.5 rounded bg-brand-copper-warm/20 border border-brand-copper-warm/30">
                          <PenTool className="w-2.5 h-2.5" />
                          Handwritten
                        </span>
                      )}
                      {!field.is_handwritten && field.engine === 'paddleocr' && (
                        <span className="flex items-center gap-1 text-[10px] text-brand-seaglass/70 px-1.5 py-0.5 rounded bg-brand-teal-atmospheric/40">
                          <Cpu className="w-2.5 h-2.5" />
                          Printed
                        </span>
                      )}

                      {isLowConf ? (
                        <span className="flex items-center gap-1 text-[10px] font-bold text-brand-gold-sunset px-2 py-0.5 rounded-full bg-brand-gold-sunset/20 border border-brand-gold-sunset">
                          <AlertTriangle className="w-2.5 h-2.5" />
                          {(field.confidence * 100).toFixed(0)}% Review
                        </span>
                      ) : (
                        <span className="text-[10px] font-medium text-brand-emerald-mint px-2 py-0.5 rounded-full bg-brand-emerald-fresh/15 border border-brand-emerald-fresh/30">
                          {(field.confidence * 100).toFixed(0)}%
                        </span>
                      )}

                      {isLowConf && (
                        <button
                          type="button"
                          onClick={() => toggleFieldVerified(name)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors ${
                            isVerified
                              ? 'bg-brand-emerald-electric/20 border-brand-emerald-electric text-brand-emerald-mint'
                              : 'bg-brand-midnight border-brand-gold-sunset/70 text-brand-gold-sunset hover:bg-brand-gold-sunset/20'
                          }`}
                        >
                          <Check className="w-2.5 h-2.5" />
                          <span>{isVerified ? 'Verified' : 'Mark Verified'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Input & Inline Revert */}
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type="text"
                        value={currentVal}
                        onChange={(e) => handleFieldChange(name, e.target.value)}
                        className={`w-full px-3 py-2 rounded-lg bg-brand-midnight/90 text-sm font-mono text-brand-white focus:outline-none transition-all ${
                          isLowConf && !isVerified
                            ? 'border border-brand-gold-sunset/80 focus:border-brand-gold-sunset focus:ring-1 focus:ring-brand-gold-sunset'
                            : 'border border-brand-teal-mountain/60 focus:border-brand-emerald-electric focus:ring-1 focus:ring-brand-emerald-electric'
                        }`}
                        placeholder={`Enter ${name.replace(/_/g, ' ')}...`}
                      />
                      <Edit3 className="w-3.5 h-3.5 text-brand-seaglass/40 absolute right-3 top-3 pointer-events-none" />
                    </div>

                    {isAmended && (
                      <button
                        type="button"
                        onClick={() => handleRevertField(name)}
                        className="p-2 rounded-lg bg-brand-midnight border border-brand-teal-mountain/60 text-brand-seaglass hover:text-brand-white hover:border-brand-emerald-fresh transition-colors"
                        title="Revert to extracted value"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Per-Digit / Character Confidence Breakdown */}
                  {showCharBreakdown && field.char_confidences && (
                    <div className="mt-2 pt-2 border-t border-brand-teal-mountain/30 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="text-[10px] text-brand-seaglass/60 mr-1">
                          Character Check:
                        </span>
                        <div className="flex items-center gap-0.5 font-mono text-xs flex-wrap">
                          {field.char_confidences.map((cc, cIdx) => (
                            <span
                              key={cIdx}
                              className={`px-1 py-0.5 rounded text-center min-w-[18px] ${
                                cc.is_low_confidence
                                  ? 'bg-brand-copper-warm/35 text-brand-gold-sunset border-b-2 border-brand-gold-sunset font-bold'
                                  : 'text-brand-seaglass/80'
                              }`}
                              title={`Character "${cc.char}" confidence: ${(cc.confidence * 100).toFixed(1)}%`}
                            >
                              {cc.char}
                            </span>
                          ))}
                        </div>
                      </div>

                      {flaggedDigitsCount > 0 && (
                        <span className="text-[10px] text-brand-gold-sunset font-medium">
                          {flaggedDigitsCount} uncertain char{flaggedDigitsCount === 1 ? '' : 's'}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Reviewer Sign-Off Credentials */}
          <div className="p-3.5 rounded-xl bg-brand-forest-shadow/30 border border-brand-teal-mountain/40 space-y-3 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <User className="w-4 h-4 text-brand-emerald-fresh" />
                <label htmlFor="ocr-reviewer-id" className="text-brand-seaglass font-medium">
                  Reviewer Identity (Required):
                </label>
              </div>
              <input
                id="ocr-reviewer-id"
                type="text"
                value={reviewerId}
                onChange={(e) => setReviewerId(e.target.value)}
                className={`px-3 py-1.5 rounded-lg bg-brand-midnight text-xs font-mono text-brand-white focus:outline-none ${
                  reviewerId.trim()
                    ? 'border border-brand-teal-mountain focus:border-brand-emerald-electric'
                    : 'border border-brand-gold-sunset focus:border-brand-gold-sunset'
                }`}
                placeholder="Reviewer ID (e.g. usr_rep_sithum)"
              />
            </div>

            {/* Mandatory Human Confirmation Attestation */}
            <label className="flex items-start gap-2.5 pt-2.5 border-t border-brand-teal-mountain/30 cursor-pointer">
              <input
                type="checkbox"
                checked={attestationChecked}
                onChange={(e) => setAttestationChecked(e.target.checked)}
                className="mt-0.5 rounded border-brand-teal-mountain bg-brand-midnight text-brand-emerald-electric focus:ring-brand-emerald-electric"
              />
              <span className="text-[11px] text-brand-seaglass leading-relaxed">
                I confirm that I have visually verified all bill values above against the uploaded image and approve them for recording in Project Arrow.
              </span>
            </label>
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
          disabled={!canSubmitConfirmation}
          title={
            !reviewerId.trim()
              ? 'Enter your Reviewer ID first'
              : unverifiedFlaggedCount > 0
                ? `Verify ${unverifiedFlaggedCount} highlighted field(s) first`
                : !attestationChecked
                  ? 'Tick the confirmation checkbox first'
                  : 'Submit confirmed bill to ledger'
          }
          className="w-full sm:w-auto flex items-center justify-center gap-2 px-8 py-3 rounded-xl bg-brand-emerald-electric text-brand-midnight text-sm font-bold tracking-wide hover:bg-brand-emerald-fresh transition-all shadow-glow-emerald disabled:opacity-45 disabled:cursor-not-allowed"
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
