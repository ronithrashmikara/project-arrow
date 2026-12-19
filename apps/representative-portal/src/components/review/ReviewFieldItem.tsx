import React from 'react';
import { AlertTriangle, Cpu, Edit3, PenTool } from 'lucide-react';
import { ExtractedField } from '../../types/ocr';
import { isFieldLowConfidence } from '../../utils/ocrConfirmation';

interface ReviewFieldItemProps {
  name: string;
  field: ExtractedField;
  currentVal: any;
  isAmended: boolean;
  onChange: (fieldName: string, value: string) => void;
}

export const ReviewFieldItem: React.FC<ReviewFieldItemProps> = ({
  name,
  field,
  currentVal,
  isAmended,
  onChange,
}) => {
  const isLowConf = isFieldLowConfidence(field);

  return (
    <div
      className={`p-3.5 rounded-xl transition-all relative ${
        isLowConf
          ? 'bg-brand-forest-shadow/90 border-2 border-brand-gold-sunset shadow-glow-gold/15'
          : 'bg-brand-forest-shadow/50 border border-brand-teal-mountain/50 hover:border-brand-teal-misty'
      }`}
    >
      {/* Field Header */}
      <div className="flex items-center justify-between gap-2 mb-2">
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
        <div className="flex items-center gap-2">
          {field.is_handwritten && (
            <span className="flex items-center gap-1 text-[10px] text-brand-gold-sunset/90 px-1.5 py-0.5 rounded bg-brand-copper-warm/20 border border-brand-copper-warm/30">
              <PenTool className="w-2.5 h-2.5" />
              Handwritten
            </span>
          )}
          {!field.is_handwritten && field.engine === 'paddleocr' && (
            <span className="flex items-center gap-1 text-[10px] text-brand-seaglass/70 px-1.5 py-0.5 rounded bg-brand-teal-atmospheric/40">
              <Cpu className="w-2.5 h-2.5" />
              Printed Text
            </span>
          )}

          {/* Low confidence badge */}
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
        </div>
      </div>

      {/* Input & Digit Breakdown */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <input
            type="text"
            value={currentVal}
            onChange={(e) => onChange(name, e.target.value)}
            className={`w-full px-3 py-2 rounded-lg bg-brand-midnight/90 text-sm font-mono text-brand-white focus:outline-none transition-all ${
              isLowConf
                ? 'border border-brand-gold-sunset/70 focus:border-brand-gold-sunset focus:ring-1 focus:ring-brand-gold-sunset'
                : 'border border-brand-teal-mountain/60 focus:border-brand-emerald-electric focus:ring-1 focus:ring-brand-emerald-electric'
            }`}
            placeholder={`Enter ${name}...`}
          />
          <Edit3 className="w-3.5 h-3.5 text-brand-seaglass/40 absolute right-3 top-3 pointer-events-none" />
        </div>
      </div>

      {/* Character/Digit Breakdown for Low-Confidence Numbers */}
      {field.char_confidences && field.char_confidences.length > 0 && isLowConf && (
        <div className="mt-2 pt-2 border-t border-brand-teal-mountain/30 flex items-center gap-1">
          <span className="text-[10px] text-brand-seaglass/60 mr-1">Digits:</span>
          <div className="flex items-center gap-0.5 font-mono text-xs">
            {field.char_confidences.map((cc, cIdx) => (
              <span
                key={cIdx}
                className={`px-1 py-0.5 rounded text-center min-w-[18px] ${
                  cc.is_low_confidence
                    ? 'bg-brand-copper-warm/30 text-brand-gold-sunset border-b-2 border-brand-gold-sunset font-bold'
                    : 'text-brand-seaglass/80'
                }`}
                title={`Accuracy: ${(cc.confidence * 100).toFixed(1)}%`}
              >
                {cc.char}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
