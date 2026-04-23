import { beforeEach, describe, expect, it } from 'bun:test';
import { AGENT_FIXTURES } from '@/server/shared/seed/fixtures/agents.fixture';
import { AgentSeeder } from '@/server/shared/seed/seeders/agent.seeder';

type StoredAgent = { id: string; name: string };
type StoredModel = { id: string; name: string };
type StoredTool = { id: string; name: string };

interface CapturedCreateAgentCall {
  name: string;
  description: string;
  systemPrompt: string;
  temperature?: number;
  modelId?: string;
  toolPermissions?: { toolId: string }[];
}

class FakeQueryAgents {
  existing: StoredAgent[] = [];
  async execute(): Promise<StoredAgent[]> {
    return this.existing;
  }
}

class FakeCreateAgent {
  created: CapturedCreateAgentCall[] = [];
  async execute(data: CapturedCreateAgentCall): Promise<StoredAgent> {
    this.created.push(data);
    return { id: `agent-${this.created.length}`, name: data.name };
  }
}

class FakeQueryModels {
  existing: StoredModel[] = [];
  async execute(): Promise<StoredModel[]> {
    return this.existing;
  }
}

class FakeQueryTools {
  existing: StoredTool[] = [];
  async execute(): Promise<StoredTool[]> {
    return this.existing;
  }
}

function buildSeeder() {
  const queryAgents = new FakeQueryAgents();
  const createAgent = new FakeCreateAgent();
  const queryModels = new FakeQueryModels();
  const queryTools = new FakeQueryTools();
  const seeder = new AgentSeeder(
    queryAgents as any,
    createAgent as any,
    queryModels as any,
    queryTools as any,
  );
  return { seeder, queryAgents, createAgent, queryModels, queryTools };
}

describe('AgentSeeder', () => {
  let queryAgents: FakeQueryAgents;
  let createAgent: FakeCreateAgent;
  let queryModels: FakeQueryModels;
  let queryTools: FakeQueryTools;
  let seeder: AgentSeeder;

  beforeEach(() => {
    ({ seeder, queryAgents, createAgent, queryModels, queryTools } = buildSeeder());
    // Pre-populate models + tools for all fixtures so default runs are clean.
    const modelNames = new Set(AGENT_FIXTURES.map((f) => f.modelName));
    let midx = 0;
    for (const name of modelNames) queryModels.existing.push({ id: `model-${midx++}`, name });
    const toolNames = new Set(AGENT_FIXTURES.flatMap((f) => f.toolNames));
    let tidx = 0;
    for (const name of toolNames) queryTools.existing.push({ id: `tool-${tidx++}`, name });
  });

  it('has scope "agents"', () => {
    expect(seeder.scope).toBe('agents');
  });

  it('creates all fixtures when agent table is empty', async () => {
    await seeder.run();
    expect(createAgent.created).toHaveLength(AGENT_FIXTURES.length);
    const names = createAgent.created.map((a) => a.name).sort();
    expect(names).toEqual([...AGENT_FIXTURES.map((a) => a.name)].sort());
  });

  it('is idempotent — skips existing agents by name', async () => {
    queryAgents.existing.push({ id: 'existing', name: AGENT_FIXTURES[0].name });
    await seeder.run();
    expect(createAgent.created).toHaveLength(AGENT_FIXTURES.length - 1);
    expect(createAgent.created.find((a) => a.name === AGENT_FIXTURES[0].name)).toBeUndefined();
  });

  it('skips all when every fixture already exists', async () => {
    for (const f of AGENT_FIXTURES) {
      queryAgents.existing.push({ id: `existing-${f.name}`, name: f.name });
    }
    await seeder.run();
    expect(createAgent.created).toHaveLength(0);
  });

  it('resolves modelName → modelId via QueryModelsUseCase', async () => {
    await seeder.run();
    const call = createAgent.created.find((a) => a.name === 'Web Research');
    expect(call).toBeDefined();
    const expectedModelId = queryModels.existing.find((m) => m.name === 'claude-sonnet-4-6')?.id;
    expect(call?.modelId).toBe(expectedModelId);
  });

  it('creates agent without modelId when model not found', async () => {
    // Wipe out registered models so nothing resolves.
    queryModels.existing = [];
    await seeder.run();
    for (const call of createAgent.created) {
      expect(call.modelId).toBeUndefined();
    }
  });

  it('resolves toolNames → toolPermissions ids via QueryToolsUseCase', async () => {
    await seeder.run();
    const call = createAgent.created.find((a) => a.name === 'Code Reviewer');
    expect(call).toBeDefined();
    const expectedIds = ['readFile', 'grep']
      .map((n) => queryTools.existing.find((t) => t.name === n)?.id)
      .filter(Boolean) as string[];
    expect(call?.toolPermissions?.map((p) => p.toolId).sort()).toEqual([...expectedIds].sort());
  });

  it('skips unknown tools with a warn but still creates the agent', async () => {
    queryTools.existing = []; // no tools registered
    await seeder.run();
    const call = createAgent.created.find((a) => a.name === 'Code Reviewer');
    expect(call).toBeDefined();
    expect(call?.toolPermissions).toEqual([]);
  });

  it('creates empty toolPermissions when fixture has no tools', async () => {
    await seeder.run();
    const call = createAgent.created.find((a) => a.name === 'Email Writer');
    expect(call).toBeDefined();
    expect(call?.toolPermissions).toEqual([]);
  });

  it('clear() is a safe no-op', async () => {
    await expect(seeder.clear()).resolves.toBeUndefined();
  });
});
