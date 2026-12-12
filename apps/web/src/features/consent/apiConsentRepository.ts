import { policyApi } from '../../lib/api';
import type {
  ConsentAction,
  ConsentPurpose,
  ConsentRecord,
  ConsentRepository,
} from './consentRepository';

function consentHeaders(): Record<string, string> {
  // Temporary until real auth (Q3).
  return {
    'X-Role': String(import.meta.env.VITE_DEV_ROLE ?? 'Owner'),
    'X-Hotel-Id': String(import.meta.env.VITE_DEV_HOTEL_ID ?? 'demo-hotel'),
  };
}

export class ApiConsentRepository implements ConsentRepository {
  async list(): Promise<ConsentRecord[]> {
    return policyApi.consent.list(consentHeaders());
  }

  async append(entry: {
    purpose: ConsentPurpose;
    action: ConsentAction;
  }): Promise<ConsentRecord> {
    return policyApi.consent.append(entry, consentHeaders());
  }
}
