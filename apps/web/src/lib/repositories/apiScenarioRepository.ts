// src/lib/repositories/apiScenarioRepository.ts

import { policyApi } from '../api';
import type {
  Scenario,
  ScenarioInput,
  ScenarioRepository,
  ScenarioUpdates,
} from './scenarioRepository';

export class ApiScenarioRepository implements ScenarioRepository {
  async list(): Promise<Scenario[]> {
    return policyApi.scenarios.list();
  }

  async create(data: ScenarioInput): Promise<Scenario> {
    return policyApi.scenarios.create(data);
  }

  async update(id: string, updates: ScenarioUpdates): Promise<Scenario> {
    const payload: ScenarioUpdates = {};
    if (updates.name !== undefined) payload.name = updates.name;
    if (updates.year !== undefined) payload.year = updates.year;
    if (updates.scope1 !== undefined) payload.scope1 = updates.scope1;
    if (updates.scope2 !== undefined) payload.scope2 = updates.scope2;
    if (updates.scope3 !== undefined) payload.scope3 = updates.scope3;
    return policyApi.scenarios.update(id, payload);
  }

  async remove(id: string): Promise<void> {
    await policyApi.scenarios.remove(id);
  }
}

export const apiScenarioRepo = new ApiScenarioRepository();
