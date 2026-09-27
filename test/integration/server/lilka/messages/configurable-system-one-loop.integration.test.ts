import { describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jsonSchema } from '@ai-sdk/provider-utils';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { SystemOneEngineAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-engine.adapter';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { ProjectRouter } from '@/server/lilka/projects/inbound/routers/project.router';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import { createTestApp, modules } from '../setup';

const engine = new SystemOneEngineAdapter();
const edge = (id: string, from: string, port: string, to: string, priority = 0) => ({ id, from, port, to, priority, enabled: true });
const terminal = (id: string, reason = id) => ({
  id,
  kind: 'terminal' as const,
  result: 'completed' as const,
  reason,
});
const noul = (id: string, order = 0) => ({
  id,
  kind: 'noul' as const,
  prompt: `${id}?`,
  enabled: true,
  order,
  threshold: 0.8,
});
const base = (nodes: DecisionGraphV1['nodes'], edges: DecisionGraphV1['edges'], entryNodeId = nodes[0]?.id ?? null): DecisionGraphV1 => ({
  version: 1,
  revision: 7,
  entryNodeId,
  maxSteps: 12,
  maxProviderCalls: 8,
  nodes,
  edges,
});
const run = async (graph: DecisionGraphV1, answers: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
  const calls: string[] = [];
  const stream = engine.run({
    model: 'jev',
    engineId: 'jev-engine',
    graph,
    userMessages: ['Assess this request'],
    defaultResponses: [],
    resolveTools: async () => ({}),
    choice: async () => {
      throw new Error('unexpected Choice');
    },
    ask: async (request) => {
      const id = Object.keys(request.questions)[0]!;
      calls.push(id);
      return { answers: { [id]: answers[id] } };
    },
    ...extra,
  });
  const chunks = [];
  let step = await stream.next();
  while (!step.done) {
    chunks.push(step.value);
    step = await stream.next();
  }
  return {
    result: step.value,
    chunks,
    calls,
    path: step.value.providerMetadata?.graphPath as Array<Record<string, unknown>>,
  };
};

describe('configured System 1 execution', () => {
  it('copies a custom graph across projects and exposes missing Tool repair through Agent inspection (CSOL-24)', async () => {
    const sourcePath = mkdtempSync(join(tmpdir(), 'lilka-graph-source-'));
    const targetPath = mkdtempSync(join(tmpdir(), 'lilka-graph-target-'));
    execFileSync('git', ['init', '--quiet', sourcePath]);
    execFileSync('git', ['init', '--quiet', targetPath]);
    const { app } = await createTestApp([modules.projects, modules.agents, modules.models, modules.providers, modules.tools]);
    try {
      const projects = app.get(ProjectRouter);
      const sourceProject = await projects.createProject({ name: 'Graph source', localFolderPath: sourcePath });
      const targetProject = await projects.createProject({ name: 'Graph destination', localFolderPath: targetPath });
      const provider = await app.get(CreateProviderUseCase).execute({ name: 'Copy graph provider', baseUrl: 'https://api.test.com' });
      const model = await app.get(CreateModelUseCase).execute({ providerId: provider.id, name: 'Copy graph model', interactionKind: 'choice' });
      const agents = app.get(AgentRouter);
      const graph = base(
        [
          { id: 'check', kind: 'noul', prompt: 'Remember?', enabled: true, order: 0, threshold: 0.8 },
          { id: 'remember', kind: 'tool', toolId: 'memory_write', argumentSource: 'fixed', arguments: {} },
          terminal('done'),
        ],
        [edge('yes', 'check', 'match', 'remember'), edge('saved', 'remember', 'success', 'done')],
      );
      const source = await agents.createAgent({
        name: 'Portable graph',
        modelId: model.id,
        scopeProjectId: sourceProject.id,
        scopeType: 'project' as never,
        decisionGraph: graph,
      });
      const copied = await agents.copyAgentToProject({ agentId: source.id, targetProjectId: targetProject.id });
      expect(copied.decisionGraph).toEqual(graph);
      expect((await agents.queryAgentById({ id: copied.id })).decisionGraph?.nodes.find((node) => node.id === 'check')).toMatchObject({
        kind: 'noul',
        prompt: 'Remember?',
      });
      const inspected = await agents.queryAgentEffectiveRuntime({ agentId: copied.id, projectId: targetProject.id });
      expect(inspected.decisionGraph?.diagnostics).toContainEqual({
        code: 'unavailable_tool_reference',
        message: 'remember: Tool memory_write is unavailable in this Agent',
      });
      expect(inspected.operations[0]?.status).toBe('incompatible');
    } finally {
      await app.close();
      rmSync(sourcePath, { recursive: true, force: true });
      rmSync(targetPath, { recursive: true, force: true });
    }
  });

  it('executes the graph saved through the Agent API and keeps the selected route after reload', async () => {
    const { app } = await createTestApp([modules.agents, modules.models, modules.providers, modules.tools]);
    try {
      const provider = await app.get(CreateProviderUseCase).execute({
        name: 'Graph execution provider',
        baseUrl: 'https://api.test.com',
      });
      const model = await app.get(CreateModelUseCase).execute({
        providerId: provider.id,
        name: 'Graph execution model',
        interactionKind: 'choice',
      });
      const router = app.get(AgentRouter);
      const created = await router.createAgent({
        name: 'Configured graph agent',
        modelId: model.id,
      });
      const graph = base(
        [
          {
            id: 'decide',
            kind: 'choice',
            prompt: 'Answer?',
            enabled: true,
            order: 0,
            options: [{ id: 'yes', description: 'Yes' }],
            sources: [],
          },
          terminal('done', 'via saved graph'),
        ],
        [edge('api-route', 'decide', 'yes', 'done')],
      );
      await router.updateAgent({ id: created.id, decisionGraph: graph, decisionEngineId: null });
      const reloaded = await router.queryAgentById({ id: created.id });
      expect(reloaded.decisionGraph).toEqual(graph);
      const { result, path } = await run(reloaded.decisionGraph!, {
        decide: { type: 'choice', choice: 'yes' },
      });
      expect(result.text).toBe('via saved graph');
      expect(result.providerMetadata?.graphRevision).toBe(7);
      expect(path.find((step) => step.kind === 'route')?.routeId).toBe('api-route');
    } finally {
      await app.close();
    }
  });

  it('routes a custom Choice answer to its configured terminal and records Engine and revision', async () => {
    const graph = base(
      [
        {
          id: 'next',
          kind: 'choice',
          prompt: 'Next?',
          enabled: true,
          order: 0,
          options: [{ id: 'answer', description: 'Answer now' }],
          sources: [],
        },
        terminal('done', 'answered'),
      ],
      [edge('chosen', 'next', 'answer', 'done')],
    );
    const { result, path, calls } = await run(graph, {
      next: { type: 'choice', choice: 'answer', confidence: 0.9 },
    });
    expect(calls).toEqual(['next']);
    expect(result.text).toBe('answered');
    expect(result.providerMetadata).toMatchObject({
      graphVersion: 1,
      graphRevision: 7,
      graphEngine: 'jev-engine',
    });
    expect(path).toEqual([
      {
        nodeId: 'next',
        kind: 'choice',
        answer: { kind: 'choice', selectedId: 'answer', confidence: 0.9 },
      },
      { nodeId: 'next', kind: 'route', routeId: 'chosen' },
      { nodeId: 'done', kind: 'terminal', effect: 'stop' },
    ]);
  });

  it('evaluates two true Noul questions and executes both configured Tool effects', async () => {
    const effects: string[] = [];
    const graph = base(
      [
        noul('memory'),
        noul('complaint', 1),
        {
          id: 'save',
          kind: 'tool',
          toolId: 'save',
          argumentSource: 'fixed',
          arguments: {},
        },
        {
          id: 'flag',
          kind: 'tool',
          toolId: 'flag',
          argumentSource: 'fixed',
          arguments: {},
        },
      ],
      [edge('next', 'memory', 'match', 'complaint'), edge('save-route', 'memory', 'match', 'save', 2), edge('flag-route', 'complaint', 'match', 'flag', 1)],
    );
    const { path, calls } = await run(
      graph,
      {
        memory: { type: 'noul', noul: 0.91 },
        complaint: { type: 'noul', noul: 0.95 },
      },
      {
        resolveTools: async () => ({
          save: {
            inputSchema: jsonSchema({ type: 'object', properties: {} }),
            execute: () => {
              effects.push('save');
              return 'saved';
            },
          },
          flag: {
            inputSchema: jsonSchema({ type: 'object', properties: {} }),
            execute: () => {
              effects.push('flag');
              return 'flagged';
            },
          },
        }),
      },
    );
    expect(calls).toEqual(['memory', 'complaint']);
    expect(effects).toEqual(['flag', 'save']);
    expect(path.filter((step) => step.kind === 'tool').map((step) => step.nodeId)).toEqual(['flag', 'save']);
  });

  it('takes the nonmatch route for a false Noul probability', async () => {
    const graph = base(
      [noul('finished'), terminal('continue'), terminal('done')],
      [edge('no', 'finished', 'nonmatch', 'continue'), edge('yes', 'finished', 'match', 'done')],
    );
    const { result, path } = await run(graph, {
      finished: { type: 'noul', noul: 0.2 },
    });
    expect(result.text).toBe('continue');
    expect(path.find((step) => step.kind === 'route')?.routeId).toBe('no');
  });

  it('routes Score by configured range and blocks on high risk', async () => {
    const graph = base(
      [
        {
          id: 'risk',
          kind: 'score',
          prompt: 'Risk?',
          enabled: true,
          order: 0,
          legend: [
            { id: 'low', label: 'Low', value: 0 },
            { id: 'high', label: 'High', value: 1 },
          ],
          ranges: [{ id: 'high', minimum: 0.7, maximum: 1 }],
        },
        {
          id: 'blocked',
          kind: 'terminal',
          result: 'blocked',
          reason: 'Risk too high',
        },
      ],
      [edge('high', 'risk', 'high', 'blocked')],
    );
    const { result, path } = await run(graph, {
      risk: { type: 'score', score: 0.9, probabilities: { 0: 0.1, 1: 0.9 } },
    });
    expect(result.finishReason).toBe('blocked');
    expect(path.find((step) => step.kind === 'route')?.routeId).toBe('high');
    expect(path.find((step) => step.kind === 'score')?.answer).toMatchObject({
      kind: 'score',
      expected: 0.9,
    });
  });

  it('routes a malformed Noul answer to the configured error terminal', async () => {
    const graph = base([noul('validity'), terminal('error')], [edge('invalid', 'validity', 'error', 'error')]);
    const { result, path } = await run(graph, {
      validity: { type: 'noul', noul: 1.4 },
    });
    expect(result.text).toBe('error');
    expect(path.find((step) => step.kind === 'route')?.routeId).toBe('invalid');
    expect(path.find((step) => step.effect === 'SYSTEM_ONE_PROVIDER_ERROR')).toBeDefined();
  });

  it('routes an out-of-contract Choice confidence to the configured error terminal', async () => {
    const graph = base(
      [
        {
          id: 'choice',
          kind: 'choice',
          prompt: 'Next?',
          enabled: true,
          order: 0,
          options: [{ id: 'yes', description: 'Yes' }],
          sources: [],
        },
        terminal('error'),
      ],
      [edge('invalid', 'choice', 'error', 'error')],
    );
    const { result, path } = await run(graph, {
      choice: { type: 'choice', choice: 'yes', confidence: 1.2 },
    });
    expect(result.text).toBe('error');
    expect(path.find((step) => step.kind === 'route')?.routeId).toBe('invalid');
  });

  it('stops before a later Tool when a terminal route has higher priority', async () => {
    let effects = 0;
    const graph = base(
      [noul('stop'), terminal('done'), { id: 'late', kind: 'tool', toolId: 'late', argumentSource: 'fixed' }],
      [edge('finish', 'stop', 'match', 'done'), edge('later', 'stop', 'match', 'late', 1)],
    );
    const { result, path } = await run(
      graph,
      { stop: { type: 'noul', noul: 0.9 } },
      {
        resolveTools: async () => ({
          late: {
            inputSchema: jsonSchema({ type: 'object', properties: {} }),
            execute: () => {
              effects++;
              return 'late';
            },
          },
        }),
      },
    );
    expect(result.text).toBe('done');
    expect(effects).toBe(0);
    expect(path.some((step) => step.nodeId === 'late')).toBe(false);
  });

  it('does not restore a removed preset route during execution', async () => {
    const graph = createSystemOneGraphPreset();
    graph.edges = graph.edges.filter((route) => route.id !== 'choose_blocked');
    const { result } = await run(graph, {
      next_action: { type: 'choice', choice: 'blocked' },
    });
    expect(result.finishReason).toBe('invalid_route');
    expect(result.providerMetadata?.terminal).toMatchObject({
      code: 'DECISION_GRAPH_ROUTE_MISSING:next_action',
    });
  });
});
