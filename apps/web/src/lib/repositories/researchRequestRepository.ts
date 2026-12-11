export type ResearchRequest = {
  id: string;
  fullName: string;
  email: string;
  institution: string;
  projectTitle: string;
  purpose: string;
  datasetIds: string[];
  shareOnHome?: boolean;
  publicTitle?: string;
  publicDescription?: string;
  sharingAgreedAt?: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';
  createdAt: string;
};

export interface ResearchRequestRepository {
  list(): Promise<ResearchRequest[]>;
  create(
    data: Omit<ResearchRequest, 'id' | 'status' | 'createdAt'>,
  ): Promise<ResearchRequest>;
}

export class InMemoryResearchRequestRepository implements ResearchRequestRepository {
  private requests: ResearchRequest[] = [];
  private nextId = 1;

  async list(): Promise<ResearchRequest[]> {
    return [...this.requests].reverse();
  }

  async create(
    data: Omit<ResearchRequest, 'id' | 'status' | 'createdAt'>,
  ): Promise<ResearchRequest> {
    const now = new Date().toISOString();
    const request: ResearchRequest = {
      ...data,
      id: String(this.nextId++),
      status: 'Pending',
      createdAt: now,
      shareOnHome: data.shareOnHome === true,
      publicTitle: data.shareOnHome ? data.publicTitle : undefined,
      publicDescription: data.shareOnHome ? data.publicDescription : undefined,
      sharingAgreedAt: data.shareOnHome ? now : undefined,
    };
    this.requests.push(request);
    return request;
  }
}

export const researchRequestRepo = new InMemoryResearchRequestRepository();
