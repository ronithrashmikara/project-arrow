import { Pill } from './Pill'

export type TrustLevel = 'verified' | 'evidence_backed' | 'self_declared' | 'estimated'

const TRUST_LABELS: Record<
  TrustLevel,
  { text: string; icon: string; tone: 'mint' | 'copper' | 'gold' }
> = {
  verified: { text: 'Verified', icon: '✓', tone: 'mint' },
  evidence_backed: { text: 'Evidence-backed', icon: '◆', tone: 'mint' },
  self_declared: { text: 'Self-declared', icon: '✎', tone: 'gold' },
  estimated: { text: 'Estimated', icon: '≈', tone: 'copper' },
}

export const TRUST_DESCRIPTIONS: Record<TrustLevel, string> = {
  verified: 'Checked by an accredited verifier.',
  evidence_backed: 'Supported by uploaded bills or meter evidence.',
  self_declared: 'Entered by the hotel without supporting evidence.',
  estimated: 'Some source data is missing, so figures are estimated.',
}

export function TrustLabel({ level }: { level: TrustLevel }) {
  const { text, icon, tone } = TRUST_LABELS[level]
  return (
    <Pill tone={tone} icon={icon}>
      <span className="sr-only">Data trust level: </span>
      {text}
    </Pill>
  )
}
