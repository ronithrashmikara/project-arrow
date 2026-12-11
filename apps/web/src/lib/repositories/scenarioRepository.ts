// src/lib/repositories/scenarioRepository.ts

import { ApiScenarioRepository } from './apiScenarioRepository';

export interface Scenario {
  id: string;
  name: string;
  year: string;
  scope1: number;
  scope2: number;
  scope3: number;
  createdAt: string;
}

export type ScenarioInput = Omit<Scenario, 'id' | 'createdAt'>;

export type ScenarioUpdates = Partial<
  Pick<Scenario, 'name' | 'year' | 'scope1' | 'scope2' | 'scope3'>
>;

export interface ScenarioRepository {
  list(): Promise<Scenario[]>;
  create(scenario: ScenarioInput): Promise<Scenario>;
  update(id: string, updates: ScenarioUpdates): Promise<Scenario>;
  remove(id: string): Promise<void>;
}

// In-memory fake implementation for development/demo
export class InMemoryScenarioRepository implements ScenarioRepository {
  private scenarios: Scenario[] = [];
  private nextId = 1;

  async list(): Promise<Scenario[]> {
    return [...this.scenarios];
  }

  async create(data: ScenarioInput): Promise<Scenario> {
    const newScenario: Scenario = {
      ...data,
      id: String(this.nextId++),
      createdAt: new Date().toISOString(),
    };
    this.scenarios.push(newScenario);
    return newScenario;
  }

  async update(id: string, updates: ScenarioUpdates): Promise<Scenario> {
    const index = this.scenarios.findIndex((s) => s.id === id);
    if (index === -1) throw new Error('Scenario not found');

    this.scenarios[index] = { ...this.scenarios[index], ...updates };
    return this.scenarios[index];
  }

  async remove(id: string): Promise<void> {
    this.scenarios = this.scenarios.filter((s) => s.id !== id);
  }
}

export const scenarioRepository: ScenarioRepository =
  new ApiScenarioRepository();
