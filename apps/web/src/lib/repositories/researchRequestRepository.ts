import { ApiResearchRequestRepository } from './apiResearchRequestRepository';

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
  approvedAt?: string;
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

export type SharedResearchRequest = {
  id: string;
  institution: string;
  publicTitle: string;
  publicDescription: string;
  datasetIds: string[];
  approvedAt: string;
  email: string;
};

export interface ResearchRequestRepository {
  list(): Promise<ResearchRequest[]>;
  listShared(): Promise<SharedResearchRequest[]>;
  create(
    data: Omit<ResearchRequest, 'id' | 'status' | 'createdAt'>,
  ): Promise<ResearchRequest>;
  update(id: string, updates: EditableRequestFields): Promise<ResearchRequest>;
  cancel(id: string): Promise<ResearchRequest>;
}

export class InMemoryResearchRequestRepository implements ResearchRequestRepository {
  private requests: ResearchRequest[] = [];
  private nextId = 1;

  // placeholder until the Verifier approval exists.
  private seededRequests: ResearchRequest[] = [
    {
      id: 'rr-1',
      fullName: 'Sample Researcher',
      email: 'coastal-research@example.org',
      institution: 'University of Colombo',
      projectTitle: 'Sample project',
      purpose: 'Sample purpose for seeded shared research.',
      datasetIds: ['district-aggregates'],
      shareOnHome: true,
      publicTitle: 'Coastal tourism emissions baseline',
      publicDescription:
        'This study estimates emissions intensity for hotels along the southern coastal belt. It uses district-level aggregates to compare properties without identifying any individual business.\n\nResults show how guest-night intensity varies between coastal districts and where further efficiency work could have the largest effect.',
      sharingAgreedAt: '2026-11-18T00:00:00.000Z',
      approvedAt: '2026-11-18T00:00:00.000Z',
      status: 'Approved',
      createdAt: '2026-11-18T00:00:00.000Z',
    },
    {
      id: 'rr-2',
      fullName: 'Sample Researcher',
      email: 'hillcountry-research@example.org',
      institution: 'Sabaragamuwa University',
      projectTitle: 'Sample project',
      purpose: 'Sample purpose for seeded shared research.',
      datasetIds: ['seasonality-series'],
      shareOnHome: true,
      publicTitle: 'Seasonal guest-night intensity in the hill country',
      publicDescription:
        'Peak and off-peak months are compared using the seasonality series for all available reporting years. The analysis focuses on changes in guest-night intensity rather than total emissions.\n\nThe note highlights which months place the greatest pressure on energy and water use, and how that pattern has shifted over time.',
      sharingAgreedAt: '2026-10-02T00:00:00.000Z',
      approvedAt: '2026-10-02T00:00:00.000Z',
      status: 'Approved',
      createdAt: '2026-10-02T00:00:00.000Z',
    },
    {
      id: 'rr-3',
      fullName: 'Sample Researcher',
      email: 'category-research@example.org',
      institution: 'Sri Lanka Institute of Tourism and Hotel Management',
      projectTitle: 'Sample project',
      purpose: 'Sample purpose for seeded shared research.',
      datasetIds: ['category-statistics'],
      shareOnHome: true,
      publicTitle: 'Category-level energy use in boutique hotels',
      publicDescription:
        'This review looks at how emissions intensity differs between SLTDA accommodation categories. It draws on category statistics to compare the typical range within each group.\n\nBoutique and small hotels are examined separately from larger resorts so that category-level differences are not hidden by national averages.',
      sharingAgreedAt: '2026-09-14T00:00:00.000Z',
      approvedAt: '2026-09-14T00:00:00.000Z',
      status: 'Approved',
      createdAt: '2026-09-14T00:00:00.000Z',
    },
    {
      id: 'rr-4',
      fullName: 'Sample Researcher',
      email: 'planning-research@example.org',
      institution: 'Ministry of Tourism Development',
      projectTitle: 'Sample project',
      purpose: 'Sample purpose for seeded shared research.',
      datasetIds: ['district-aggregates'],
      shareOnHome: true,
      publicTitle: 'District emissions trends for regional planning',
      publicDescription:
        'A regional planning note that uses district totals and guest-night figures to describe current emissions trends. It is intended to support planning discussions rather than to rank individual properties.\n\nThe note also flags districts where the data suggests further investigation would be useful.',
      sharingAgreedAt: '2026-08-21T00:00:00.000Z',
      approvedAt: '2026-08-21T00:00:00.000Z',
      status: 'Approved',
      createdAt: '2026-08-21T00:00:00.000Z',
    },
  ];

  async list(): Promise<ResearchRequest[]> {
    return [...this.requests].reverse();
  }

  async listShared(): Promise<SharedResearchRequest[]> {
    return [...this.seededRequests, ...this.requests]
      .filter(
        (request) =>
          request.status === 'Approved' &&
          request.shareOnHome === true &&
          !!request.publicTitle &&
          !!request.publicDescription &&
          !!request.approvedAt,
      )
      .sort((a, b) => (b.approvedAt as string).localeCompare(a.approvedAt as string))
      .map((request) => ({
        id: request.id,
        institution: request.institution,
        publicTitle: request.publicTitle as string,
        publicDescription: request.publicDescription as string,
        datasetIds: request.datasetIds,
        approvedAt: request.approvedAt as string,
        email: request.email,
      }));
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

export const researchRequestRepo = new ApiResearchRequestRepository();
