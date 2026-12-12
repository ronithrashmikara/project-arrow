import type { ConsentAction, ConsentPurpose } from './consentRepository';

export const PURPOSE_LABELS: Record<ConsentPurpose, string> = {
  policy_dashboards: 'Policy dashboards',
  research_sharing: 'Approved research',
};

export const ACTION_LABELS: Record<ConsentAction, string> = {
  granted: 'Granted',
  withdrawn: 'Withdrawn',
};
