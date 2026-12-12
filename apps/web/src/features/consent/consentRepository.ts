// src/features/consent/consentRepository.ts

import { ApiConsentRepository } from './apiConsentRepository';

export type ConsentPurpose = 'policy_dashboards' | 'research_sharing';
export type ConsentAction = 'granted' | 'withdrawn';

export type ConsentRecord = {
  id: string;
  purpose: ConsentPurpose;
  action: ConsentAction;
  recordedAt: string;
  recordedBy: string;
};

export interface ConsentRepository {
  list(): Promise<ConsentRecord[]>;
  append(entry: {
    purpose: ConsentPurpose;
    action: ConsentAction;
  }): Promise<ConsentRecord>;
}

// Append-only in-memory fake for development/demo.
export class InMemoryConsentRepository implements ConsentRepository {
  private records: ConsentRecord[] = [];
  private nextId = 1;

  async list(): Promise<ConsentRecord[]> {
    return [...this.records];
  }

  async append(entry: {
    purpose: ConsentPurpose;
    action: ConsentAction;
  }): Promise<ConsentRecord> {
    const record: ConsentRecord = {
      id: String(this.nextId++),
      purpose: entry.purpose,
      action: entry.action,
      recordedAt: new Date().toISOString(),
      recordedBy: 'demo-owner',
    };
    this.records.unshift(record);
    return record;
  }
}

export const consentRepo: ConsentRepository = new ApiConsentRepository();
