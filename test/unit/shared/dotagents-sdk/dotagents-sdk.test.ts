import { describe, expect, it } from 'bun:test';
import {
  composeHooks,
  type DotAgentsContext,
  type DotAgentsDecisionsClient,
  type DotAgentsModelClient,
  defineHook,
  defineTool,
  defineToolPack,
  isDefinedHook,
  isDefinedTool,
  isDefinedToolPack,
  z,
} from '@/shared/dotagents-sdk';

function makeContext<THost extends Record<string, unknown>>(host: THost, overrides?: Partial<DotAgentsContext<THost>>): DotAgentsContext<THost> {
  const model: DotAgentsModelClient = {
    id: 'anthropic/claude-sonnet-4-5',
    provider: 'anthropic',
    generateText: async ({ prompt }) => ({ text: `model:${prompt ?? ''}` }),
    generateObject: async ({ schema }) => ({ object: schema.parse({}) }),
  };
  return {
    model,
    actor: { kind: 'agent', id: 'agent-1', name: 'lilkagent', depth: 0 },
    workspace: {
      projectId: 'proj-1',
      projectRoot: '/tmp/project',
      agentsRoot: '/tmp/project/.agents',
      globalAgentsRoot: '/tmp/.agents',
      cwd: '/tmp/project',
    },
    session: {
      runId: 'run-1',
      conversationId: 'conv-1',
      taskId: null,
      principal: 'user-1',
    },
    log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    host,
    ...overrides,
  };
}

describe('@dotagents/sdk', () => {
  it('defines a typed tool with JSON Schema derivation and narrowed host capabilities', async () => {
    const readTool = defineTool({
      name: 'read_excerpt',
      description: 'Reads a file excerpt and optionally summarizes it with supportModel.',
      pack: 'filesystem',
      readOnly: true,
      capabilities: ['workspace'] as const,
      input: z.object({
        path: z.string(),
        maxLines: z.number().int().positive().default(50),
      }),
      async execute(input, ctx) {
        const validated = await ctx.host.workspace.validateRead(input.path);
        const summary = ctx.supportModel ? (await ctx.supportModel.generateText({ prompt: validated })).text : validated;
        // Required model is always accessible without optional chaining
        const main = await ctx.model.generateText({ prompt: `${summary}:${input.maxLines}` });
        return { path: validated, summary: main.text };
      },
    });

    expect(isDefinedTool(readTool)).toBe(true);
    expect(readTool.runtime).toBe('in-process');
    expect(readTool.capabilities).toEqual(['workspace']);
    expect(readTool.parametersJsonSchema).toMatchObject({
      type: 'object',
      properties: {
        path: { type: 'string' },
        maxLines: { type: 'integer' },
      },
      required: ['path'],
    });

    const ctx = makeContext({
      workspace: {
        validateRead: async (path: string) => `/resolved/${path}`,
        validateWrite: async (path: string) => `/resolved/${path}`,
      },
    });

    const result = await readTool.execute({ path: 'README.md', maxLines: 10 }, ctx);
    expect(result).toEqual({ path: '/resolved/README.md', summary: 'model:/resolved/README.md:10' });
  });

  it('supports .extend() middleware wrapping and tool packs', async () => {
    const baseTool = defineTool({
      name: 'echo',
      description: 'Echoes text.',
      input: z.object({ text: z.string() }),
      async execute(input) {
        return { echoed: input.text };
      },
    });

    expect(baseTool.runtime).toBe('sandbox');

    const wrapped = baseTool.extend({
      timeoutMs: 15_000,
      async execute(input, ctx, next) {
        const inner = await next(input, ctx);
        return { echoed: `[${ctx.actor.kind}] ${inner.echoed}` };
      },
    });

    const pack = defineToolPack({ name: 'demo', tools: [wrapped] });
    expect(isDefinedToolPack(pack)).toBe(true);
    expect(pack.tools).toHaveLength(1);

    const subagentCtx = makeContext({}, { actor: { kind: 'subagent', id: 'sub-1', name: 'researcher', depth: 1, parentRunId: 'run-0' } });
    const out = await wrapped.execute({ text: 'hello' }, subagentCtx);
    expect(out).toEqual({ echoed: '[subagent] hello' });
    expect(wrapped.timeoutMs).toBe(15_000);
  });

  it('defines event-typed hooks, .extend(), and composeHooks() with optional decisions API', async () => {
    const guardHook = defineHook({
      name: 'guard_shell',
      event: 'tool_calling_before',
      match: { toolName: ['run_command'] },
      onFailure: 'stop',
      async run(event, ctx) {
        if (!ctx.decisions) return;
        const risk = await ctx.decisions.predicate({
          prompt: 'Is this command destructive?',
          state: JSON.stringify(event.toolInput),
        });
        if (risk.value) {
          return { block: { reason: `Blocked ${event.toolName}` } };
        }
      },
    });

    const auditHook = defineHook({
      name: 'tag_input',
      event: 'tool_calling_before',
      async run() {
        return { patchInput: { audited: true } };
      },
    });

    const composed = composeHooks({
      name: 'strict_guard',
      event: 'tool_calling_before',
      hooks: [auditHook, guardHook],
    });

    expect(isDefinedHook(guardHook)).toBe(true);
    expect(isDefinedHook(composed)).toBe(true);

    const decisions: DotAgentsDecisionsClient = {
      predicate: async () => ({ value: true, probability: 0.95, confidence: 0.9 }),
      choice: async () => ({ selectedId: null, abstained: true }),
      score: async () => ({ expected: 0, probabilities: {} }),
    };

    const result = await composed.run(
      { event: 'tool_calling_before', operationId: 'op-1', toolName: 'run_command', toolInput: { command: 'rm -rf /' } },
      makeContext({}, { decisions }),
    );
    expect(result).toMatchObject({ block: { reason: 'Blocked run_command' } });
  });

  it('enforces compile-time safety on hook return effects, composeHooks events, and undeclared host capabilities', () => {
    const userHook = defineHook({
      name: 'valid_user_message',
      event: 'user_message_before',
      async run(event) {
        return { appendContext: [{ section: 'memory', content: event.prompt }] };
      },
    });

    expect(() =>
      composeHooks({
        name: 'mismatched_compose',
        event: 'tool_calling_before',
        // @ts-expect-error cannot compose a user_message_before hook inside tool_calling_before
        hooks: [userHook],
      }),
    ).toThrow(/Cannot compose hook/);

    defineHook({
      name: 'invalid_effect_typecheck',
      event: 'tool_calling_after',
      // @ts-expect-error tool_calling_after only allows patchOutput, not block
      async run() {
        return { block: { reason: 'not allowed here' } };
      },
    });

    defineTool({
      name: 'undeclared_capability_typecheck',
      description: 'Checks host capability narrowing.',
      input: z.object({}),
      async execute(_input, ctx) {
        // @ts-expect-error workspace capability was not declared in `capabilities`
        return ctx.host.workspace;
      },
    });

    expect(true).toBe(true);
  });
});
