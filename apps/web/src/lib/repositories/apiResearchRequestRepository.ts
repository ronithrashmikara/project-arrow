import { policyApi } from '../api';
import type {
  EditableRequestFields,
  ResearchRequest,
  ResearchRequestRepository,
  SharedResearchRequest,
} from './researchRequestRepository';

export class ApiResearchRequestRepository implements ResearchRequestRepository {
  async list(): Promise<ResearchRequest[]> {
    return policyApi.research.list();
  }

  async listShared(): Promise<SharedResearchRequest[]> {
    return policyApi.research.listShared();
  }

  async create(
    data: Omit<ResearchRequest, 'id' | 'status' | 'createdAt'>,
  ): Promise<ResearchRequest> {
    return policyApi.research.create(data);
  }

  async update(id: string, updates: EditableRequestFields): Promise<ResearchRequest> {
    const payload: EditableRequestFields = {};
    if (updates.fullName !== undefined) payload.fullName = updates.fullName;
    if (updates.email !== undefined) payload.email = updates.email;
    if (updates.institution !== undefined) payload.institution = updates.institution;
    if (updates.projectTitle !== undefined) payload.projectTitle = updates.projectTitle;
    if (updates.purpose !== undefined) payload.purpose = updates.purpose;
    if (updates.datasetIds !== undefined) payload.datasetIds = updates.datasetIds;
    if (updates.publicTitle !== undefined) payload.publicTitle = updates.publicTitle;
    if (updates.publicDescription !== undefined)
      payload.publicDescription = updates.publicDescription;
    return policyApi.research.update(id, payload);
  }

  async cancel(id: string): Promise<ResearchRequest> {
    return policyApi.research.cancel(id);
  }
}

export const apiResearchRequestRepo = new ApiResearchRequestRepository();
