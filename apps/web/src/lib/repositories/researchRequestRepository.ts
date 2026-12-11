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

export type EditableRequestFields = Partial<
  Pick<
    ResearchRequest,
    | 'fullName'
    | 'email'
    | 'institution'
    | 'projectTitle'
    | 'purpose'
    | 'datasetIds'
    | 'publicTitle'
    | 'publicDescription'
  >
>;

export interface ResearchRequestRepository {
  list(): Promise<ResearchRequest[]>;
  create(
    data: Omit<ResearchRequest, 'id' | 'status' | 'createdAt'>,
  ): Promise<ResearchRequest>;
  update(id: string, updates: EditableRequestFields): Promise<ResearchRequest>;
  cancel(id: string): Promise<ResearchRequest>;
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

  async update(id: string, updates: EditableRequestFields): Promise<ResearchRequest> {
    const request = this.requests.find((item) => item.id === id);
    if (!request) throw new Error('Request not found');
    if (request.status !== 'Pending') {
      throw new Error('Only pending requests can be edited');
    }

    if (updates.fullName !== undefined) request.fullName = updates.fullName;
    if (updates.email !== undefined) request.email = updates.email;
    if (updates.institution !== undefined) request.institution = updates.institution;
    if (updates.projectTitle !== undefined) request.projectTitle = updates.projectTitle;
    if (updates.purpose !== undefined) request.purpose = updates.purpose;
    if (updates.datasetIds !== undefined) request.datasetIds = updates.datasetIds;

    if (request.shareOnHome === true) {
      if (updates.publicTitle !== undefined) request.publicTitle = updates.publicTitle;
      if (updates.publicDescription !== undefined) {
        request.publicDescription = updates.publicDescription;
      }
    }

    return { ...request };
  }

  async cancel(id: string): Promise<ResearchRequest> {
    const request = this.requests.find((item) => item.id === id);
    if (!request) throw new Error('Request not found');
    if (request.status !== 'Pending') {
      throw new Error('Only pending requests can be cancelled');
    }

    request.status = 'Cancelled';
    return { ...request };
  }
}

export const researchRequestRepo = new InMemoryResearchRequestRepository();
