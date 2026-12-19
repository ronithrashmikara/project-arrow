import React from 'react';
import { CheckCircle2, History, PlusCircle } from 'lucide-react';
import { HumanConfirmationResponse } from '../types/ocr';

interface ConfirmedResultCardProps {
  confirmedResult: HumanConfirmationResponse;
  onCaptureAnother: () => void;
  onViewLedger: () => void;
}

export const ConfirmedResultCard: React.FC<ConfirmedResultCardProps> = ({
  confirmedResult,
  onCaptureAnother,
  onViewLedger,
}) => {
  return (
    <div className="max-w-2xl mx-auto bg-brand-forest-deep border border-brand-teal-mountain/60 rounded-2xl p-8 text-center space-y-6 shadow-2xl animate-in zoom-in-95 duration-300">
      <div className="w-16 h-16 rounded-full bg-brand-emerald-electric/20 border-2 border-brand-emerald-electric text-brand-emerald-electric flex items-center justify-center mx-auto shadow-glow-emerald">
        <CheckCircle2 className="w-8 h-8" />
      </div>

      <div className="space-y-2">
        <span className="px-3 py-1 rounded-full text-xs font-semibold bg-brand-emerald-fresh/15 border border-brand-emerald-fresh/40 text-brand-emerald-mint uppercase tracking-wider">
          Verified & Recorded
        </span>
        <h2 className="text-2xl font-bold text-brand-white">
          Bill Confirmed & Saved
        </h2>
        <p className="text-xs text-brand-seaglass/70 max-w-md mx-auto">
          Verified figures have been recorded in Confirmed Ledger History and prepared for sustainability reporting.
        </p>
      </div>

      <div className="bg-brand-midnight/90 border border-brand-teal-mountain/50 rounded-xl p-4 text-left font-mono text-xs space-y-2">
        <div className="flex justify-between text-brand-seaglass/50 text-[10px] pb-1 border-b border-brand-teal-mountain/30">
          <span>VERIFIED FIELD</span>
          <span>COMMITTED VALUE</span>
        </div>
        {Object.entries(confirmedResult.verified_fields).map(([k, v]) => (
          <div key={k} className="flex justify-between items-center py-0.5">
            <span className="text-brand-seaglass capitalize">{k.replace(/_/g, ' ')}:</span>
            <span className="text-brand-emerald-mint font-bold">{String(v)}</span>
          </div>
        ))}
        <div className="pt-2 border-t border-brand-teal-mountain/30 text-[10px] text-brand-seaglass/60 flex justify-between">
          <span>Confirmed By: {confirmedResult.confirmed_by}</span>
          <span>{new Date(confirmedResult.confirmed_at).toLocaleTimeString()}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3">
        <button
          onClick={onCaptureAnother}
          className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-emerald-electric text-brand-midnight text-xs font-bold tracking-wide hover:bg-brand-emerald-fresh transition-all shadow-glow-emerald"
        >
          <PlusCircle className="w-4 h-4" />
          <span>Capture Another Bill</span>
        </button>
        <button
          onClick={onViewLedger}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-brand-forest-shadow border border-brand-teal-mountain/60 text-brand-white text-xs font-semibold hover:border-brand-emerald-fresh transition-all"
        >
          <History className="w-4 h-4 text-brand-emerald-mint" />
          <span>View Ledger History</span>
        </button>
      </div>
    </div>
  );
};
