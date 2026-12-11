export type ResearchRequest = {
  id: string;
  fullName: string;
  email: string;
  institution: string;
  projectTitle: string;
  purpose: string;
  datasetIds: string[];
  status: 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';
  createdAt: string;
};

export interface ResearchRequestRepository {
  create(
    data: Omit<ResearchRequest, 'id' | 'status' | 'createdAt'>,
  ): Promise<ResearchRequest>;
}

export class InMemoryResearchRequestRepository implements ResearchRequestRepository {
  private requests: ResearchRequest[] = [];
  private nextId = 1;

  async create(
    data: Omit<ResearchRequest, 'id' | 'status' | 'createdAt'>,
  ): Promise<ResearchRequest> {
    const request: ResearchRequest = {
      ...data,
      id: String(this.nextId++),
      status: 'Pending',
      createdAt: new Date().toISOString(),
    };
    this.requests.push(request);
    return request;
  }
}

export const researchRequestRepo = new InMemoryResearchRequestRepository();
