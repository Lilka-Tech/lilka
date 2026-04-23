import { beforeEach, describe, expect, it } from 'bun:test';
import { AGENCY_FIXTURES } from '@/server/shared/seed/fixtures/agencies.fixture';
import { AGENT_FIXTURES } from '@/server/shared/seed/fixtures/agents.fixture';
import { AgencySeeder } from '@/server/shared/seed/seeders/agency.seeder';

type StoredAgency = { id: string; name: string };
type StoredAgent = { id: string; name: string };

interface CapturedCreateAgencyCall {
  name: string;
  description: string;
  outputFormat?: string;
  enableDirectChat?: boolean;
}

class FakeQueryAgencies {
  existing: StoredAgency[] = [];
  async execute(): Promise<StoredAgency[]> {
    return this.existing;
  }
}

class FakeCreateAgency {
  created: CapturedCreateAgencyCall[] = [];
  async execute(data: CapturedCreateAgencyCall): Promise<StoredAgency> {
    this.created.push(data);
    return { id: `agency-${this.created.length}`, name: data.name };
  }
}

class FakeQueryAgents {
  existing: StoredAgent[] = [];
  async execute(): Promise<StoredAgent[]> {
    return this.existing;
  }
}

function buildSeeder() {
  const queryAgencies = new FakeQueryAgencies();
  const createAgency = new FakeCreateAgency();
  const queryAgents = new FakeQueryAgents();
  const seeder = new AgencySeeder(queryAgencies as any, createAgency as any, queryAgents as any);
  return { seeder, queryAgencies, createAgency, queryAgents };
}

/** Popula o fake de agentes com todos os AgentFixture.name. */
function seedAllAgents(fake: FakeQueryAgents) {
  fake.existing = AGENT_FIXTURES.map((a, i) => ({ id: `agent-${i}`, name: a.name }));
}

describe('AgencySeeder', () => {
  let queryAgencies: FakeQueryAgencies;
  let createAgency: FakeCreateAgency;
  let queryAgents: FakeQueryAgents;
  let seeder: AgencySeeder;

  beforeEach(() => {
    ({ seeder, queryAgencies, createAgency, queryAgents } = buildSeeder());
    seedAllAgents(queryAgents);
  });

  it('has scope "agencies"', () => {
    expect(seeder.scope).toBe('agencies');
  });

  it('creates all fixtures when agency table is empty', async () => {
    await seeder.run();
    expect(createAgency.created).toHaveLength(AGENCY_FIXTURES.length);
    const names = createAgency.created.map((a) => a.name).sort();
    expect(names).toEqual([...AGENCY_FIXTURES.map((a) => a.name)].sort());
  });

  it('is idempotent — skips existing agencies by name', async () => {
    queryAgencies.existing.push({ id: 'existing', name: AGENCY_FIXTURES[0].name });
    await seeder.run();
    expect(createAgency.created).toHaveLength(AGENCY_FIXTURES.length - 1);
    expect(
      createAgency.created.find((a) => a.name === AGENCY_FIXTURES[0].name),
    ).toBeUndefined();
  });

  it('skips all when every fixture already exists', async () => {
    for (const f of AGENCY_FIXTURES) {
      queryAgencies.existing.push({ id: `existing-${f.name}`, name: f.name });
    }
    await seeder.run();
    expect(createAgency.created).toHaveLength(0);
  });

  it('throws a helpful error when a referenced agent is missing (Run AgentSeeder first)', async () => {
    queryAgents.existing = []; // no agents at all
    const missingAgent = AGENCY_FIXTURES[0].agentNames[0];
    const agencyName = AGENCY_FIXTURES[0].name;

    await expect(seeder.run()).rejects.toThrow(
      new RegExp(
        `Agency "${agencyName}" references missing agent "${missingAgent}"\\. Run AgentSeeder first\\.`,
      ),
    );
    expect(createAgency.created).toHaveLength(0);
  });

  it('throws when only some referenced agents exist', async () => {
    // Keep only the first agent from the first fixture — the second one is missing.
    const firstAgentName = AGENCY_FIXTURES[0].agentNames[0];
    queryAgents.existing = [{ id: 'a-only', name: firstAgentName }];

    await expect(seeder.run()).rejects.toThrow(/references missing agent/);
  });

  it('passes name + description + sensible defaults to CreateAgencyUseCase', async () => {
    await seeder.run();
    const first = createAgency.created[0];
    expect(first.name).toBe(AGENCY_FIXTURES[0].name);
    expect(first.description).toBe(AGENCY_FIXTURES[0].description);
    expect(first.outputFormat).toBe('md');
    expect(first.enableDirectChat).toBe(false);
  });

  it('clear() is a safe no-op', async () => {
    await expect(seeder.clear()).resolves.toBeUndefined();
  });
});
