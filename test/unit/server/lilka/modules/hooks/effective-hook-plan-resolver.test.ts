import { describe, expect, it } from 'bun:test';
import { EffectiveHookPlanResolver, type HookPlanDefinition } from '@/server/lilka/hooks/application/planning';

const resolver = new EffectiveHookPlanResolver();
const ids = {
  user: '00000000-0000-4000-8000-000000000001',
  project: '00000000-0000-4000-8000-000000000002',
  agent: '00000000-0000-4000-8000-000000000003',
};
const definition = (ownerType: 'user' | 'project' | 'agent', overrides: Partial<HookPlanDefinition> = {}): HookPlanDefinition => ({
  id: `${ownerType}-hook`,
  ownerType,
  ownerId: ids[ownerType],
  event: 'tool_calling_after',
  resolution: 'override',
  enabled: true,
  order: 0,
  condition: null,
  revision: 1,
  actions: [],
  ...overrides,
});
const input = (definitions: HookPlanDefinition[]) => ({
  event: 'tool_calling_after' as const,
  owners: ids,
  metadata: {},
  definitions,
});

describe('EffectiveHookPlanResolver', () => {
  it('selects Agent before Project and User for override', () => {
    expect(resolver.resolve(input([definition('user'), definition('project'), definition('agent')])).definitions[0]?.ownerType).toBe('agent');
  });
  it('falls back to Project when Agent is absent', () => {
    expect(resolver.resolve(input([definition('user'), definition('project')])).definitions[0]?.ownerType).toBe('project');
  });
  it('falls back to User when narrower scopes are absent', () => {
    expect(resolver.resolve(input([definition('user')])).definitions[0]?.ownerType).toBe('user');
  });
  it('treats an Agent disabled override as a terminal empty plan', () => {
    const plan = resolver.resolve(input([definition('user'), definition('agent', { enabled: false })]));
    expect(plan.definitions).toEqual([]);
    expect(plan.resolution).toMatchObject({ mode: 'empty', winnerId: 'agent-hook', disabled: true });
  });
  it('treats a Project disabled override as terminal when Agent is absent', () => {
    expect(resolver.resolve(input([definition('user'), definition('project', { enabled: false })])).resolution).toMatchObject({
      winnerId: 'project-hook',
      disabled: true,
    });
  });
  it('composes enabled definitions from User through Project to Agent', () => {
    const definitions = [
      definition('agent', { resolution: 'compose' }),
      definition('user', { resolution: 'compose' }),
      definition('project', { resolution: 'compose' }),
    ];
    expect(resolver.resolve(input(definitions)).definitions.map((item) => item.ownerType)).toEqual(['user', 'project', 'agent']);
  });
  it('places the winning override among compose definitions by scope, order, and ID', () => {
    const definitions = [
      definition('agent', { id: 'agent-compose', resolution: 'compose' }),
      definition('project', { id: 'project-override', order: 2 }),
      definition('project', { id: 'project-compose-z', resolution: 'compose', order: 2 }),
      definition('project', { id: 'project-compose-a', resolution: 'compose', order: 1 }),
      definition('user', { id: 'user-compose', resolution: 'compose' }),
    ];
    const plan = resolver.resolve(input(definitions));
    expect(plan.definitions.map((item) => item.id)).toEqual(['user-compose', 'project-compose-a', 'project-compose-z', 'project-override', 'agent-compose']);
    expect(plan.resolution.mode).toBe('mixed');
    expect(plan.resolution.winnerId).toBe('project-override');
    expect(plan.definitions.map((item) => [item.ownerType, item.revision])).toEqual([
      ['user', 1],
      ['project', 1],
      ['project', 1],
      ['project', 1],
      ['agent', 1],
    ]);
    expect(resolver.resolve(input(definitions)).revision).toBe(plan.revision);
  });
  it('retains compose definitions when a disabled override suppresses its own chain', () => {
    const plan = resolver.resolve(
      input([
        definition('user', { resolution: 'compose' }),
        definition('project', { resolution: 'override' }),
        definition('agent', { resolution: 'override', enabled: false }),
      ]),
    );
    expect(plan.definitions.map((item) => item.id)).toEqual(['user-hook']);
    expect(plan.resolution).toMatchObject({ mode: 'compose', winnerId: 'agent-hook', disabled: true });
  });
  it('falls through a false override condition while retaining compose definitions', () => {
    const plan = resolver.resolve({
      ...input([
        definition('agent', { condition: { op: 'eq', path: 'tool.name', value: 'bash' } }),
        definition('project', { resolution: 'compose' }),
        definition('user'),
      ]),
      metadata: { tool: { name: 'read' } },
    });
    expect(plan.definitions.map((item) => item.id)).toEqual(['user-hook', 'project-hook']);
    expect(plan.resolution.mode).toBe('mixed');
    expect(plan.resolution.winnerId).toBe('user-hook');
  });
  it('sorts definitions by explicit order and stable ID inside a scope', () => {
    const definitions = [
      definition('user', { id: 'z', resolution: 'compose', order: 1 }),
      definition('user', { id: 'b', resolution: 'compose' }),
      definition('user', { id: 'a', resolution: 'compose' }),
    ];
    expect(resolver.resolve(input(definitions)).definitions.map((item) => item.id)).toEqual(['a', 'b', 'z']);
  });
  it('omits disabled compose definitions without terminating inheritance', () => {
    const definitions = [
      definition('user', { resolution: 'compose' }),
      definition('project', { resolution: 'compose', enabled: false }),
      definition('agent', { resolution: 'compose' }),
    ];
    expect(resolver.resolve(input(definitions)).definitions.map((item) => item.ownerType)).toEqual(['user', 'agent']);
  });
  it('returns an explicit empty plan when no definition applies', () => {
    expect(resolver.resolve(input([]))).toMatchObject({ definitions: [], resolution: { mode: 'empty' } });
  });
  it('falls through a false override condition and records the explanation', () => {
    const agent = definition('agent', { condition: { op: 'eq', path: 'tool.name', value: 'bash' } });
    const plan = resolver.resolve({ ...input([definition('user'), agent]), metadata: { tool: { name: 'read' } } });
    expect(plan.definitions[0]?.ownerType).toBe('user');
    expect(plan.evaluations[0]).toMatchObject({ definitionId: 'agent-hook', matched: false, expression: 'tool.name eq' });
  });
  it('matches nested bounded conditions without exposing compared values', () => {
    const condition = {
      op: 'all',
      conditions: [
        { op: 'exists', path: 'tool.name' },
        { op: 'not', condition: { op: 'in', path: 'tool.status', value: ['error'] } },
      ],
    } as const;
    const plan = resolver.resolve({ ...input([definition('agent', { condition })]), metadata: { tool: { name: 'bash', status: 'ok' }, secret: 'never-copy' } });
    expect(plan.definitions).toHaveLength(1);
    expect(JSON.stringify(plan)).not.toContain('never-copy');
  });
  it('records false Action conditions while retaining the immutable action decision', () => {
    const action = {
      id: 'action-a',
      enabled: true,
      order: 0,
      revision: 3,
      condition: { op: 'gt', path: 'context.tokenCount', value: 100 } as const,
      config: { kind: 'transform' },
      failurePolicy: { kind: 'continue' },
    };
    const plan = resolver.resolve({ ...input([definition('agent', { actions: [action] })]), metadata: { context: { tokenCount: 10 } } });
    expect(plan.definitions[0]?.actions[0]).toMatchObject({ id: 'action-a', applicable: false, expression: 'context.tokenCount gt' });
  });
  it('captures definition and Action revisions in a stable revision hash', () => {
    const action = {
      id: 'action-a',
      enabled: true,
      order: 0,
      revision: 3,
      condition: null,
      config: { kind: 'transform' },
      failurePolicy: { kind: 'continue' },
    };
    const first = resolver.resolve(input([definition('agent', { revision: 7, actions: [action] })]));
    const second = resolver.resolve(input([definition('agent', { revision: 7, actions: [action] })]));
    expect(first.revision).toBe(second.revision);
    expect(first.definitions[0]).toMatchObject({ revision: 7, actions: [{ revision: 3 }] });
  });
  it('returns a deeply immutable plan snapshot', () => {
    const plan = resolver.resolve(input([definition('agent')]));
    expect(Object.isFrozen(plan)).toBe(true);
    expect(Object.isFrozen(plan.definitions)).toBe(true);
    expect(Object.isFrozen(plan.definitions[0])).toBe(true);
  });
  it('evaluates System One decision metadata paths combined with static gates', () => {
    const plan = resolver.resolve({
      event: 'user_message_before',
      owners: ids,
      metadata: {
        trigger: { kind: 'conversation' },
        decision: { run_gate: { probability: 0.85 } },
      },
      definitions: [
        definition('agent', {
          event: 'user_message_before',
          condition: {
            op: 'all',
            conditions: [
              { op: 'eq', path: 'trigger.kind', value: 'conversation' },
              { op: 'gte', path: 'decision.run_gate.probability', value: 0.7 },
            ],
          },
        }),
      ],
    });
    expect(plan.definitions[0]?.actions).toBeDefined();
  });
});
