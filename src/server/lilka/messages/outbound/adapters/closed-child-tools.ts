import type { ToolSet } from 'ai';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitiveOperationUnsupportedError } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-operation-error';
import { AgentActionAdapter, type AgentActionTarget } from '@/server/lilka/hooks/outbound/actions/agent-action.adapter';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { type AdvisorPolicy, resolveAdvisorPolicy } from '@/server/shared/types/advisor-policy';
import type { AdvisorStreamEvent, SubagentStreamEvent } from '@/server/shared/types/message-generation.type';
import type { AdvisorExecutorContract } from '../../domain/contracts/advisor-executor.contract';
import type { SubagentExecutionContext, SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import { childDeniedEngines, snapshotChildAgent } from './cognitive-child-stream';

export const CLOSED_DELEGATION_TOOL_NAME = 'cognitive_delegate';
const closedDelegationExecutors = new WeakSet<object>();
type AdvisorBinding = {
  advisorAgentId: string;
  advisorName: string;
  advisorPolicy?: AdvisorPolicy | null;
  policyFingerprint?: string;
};
type Bindings = Record<string, AdvisorBinding>;
type ChildEvent = AdvisorStreamEvent | SubagentStreamEvent;
type SubagentRoutingPlan = {
  agentIds: string[];
  strategy: 'parallel' | 'sequential';
  count: number;
};

function childFingerprint(agent: AgentEntity): string {
  return JSON.stringify({
    engines: (agent.resolvedExecutionSequence ?? []).map(({ type, id }) => ({
      type,
      id,
    })),
    toolUseMode: agent.toolUseMode,
    skillUseMode: agent.skillUseMode,
    mcpUseMode: agent.mcpUseMode,
  });
}

/** Keep one instance for the complete run, including every tool/capability refresh. */
export function createClosedChildBudget(maxCount = 3, maxConcurrent = 3) {
  return {
    maxCount,
    maxConcurrent,
    attempts: 0,
    counts: new Map<string, number>(),
    active: new Set<string>(),
    completed: new Set<string>(),
  };
}
export type ClosedChildBudget = ReturnType<typeof createClosedChildBudget>;

type ClosedChildToolsInput = {
  parentAgent: AgentEntity;
  goal: string;
  depth: number;
  maxDepth?: number;
  budget: ClosedChildBudget;
  advisorBindings: Bindings;
  loadAdvisor(id: string): Promise<AgentEntity>;
  refreshAdvisorBindings(): Promise<Bindings>;
  advisorExecutor: AdvisorExecutorContract;
  /** Present only if the runtime grants dynamic delegation for this run. */
  dynamic?: {
    executor: SubagentExecutorContract;
    model: ModelEntity;
    isStillPermitted(): Promise<boolean>;
  };
  userSettings: UserSettingsEntity;
  executionContext?: SubagentExecutionContext;
  abortSignal?: AbortSignal;
  onEvent?(event: ChildEvent): void | Promise<void>;
};

function unsupported(reason: string): never {
  throw new CognitiveOperationUnsupportedError('subagent_selection', reason);
}

async function executeBounded<T>(input: ClosedChildToolsInput, key: string, execute: () => AsyncGenerator<ChildEvent, T>): Promise<T> {
  const { budget } = input;
  input.abortSignal?.throwIfAborted();
  if (input.depth + 1 >= (input.maxDepth ?? 3)) unsupported('child_depth_limit');
  const binding = Object.values(input.advisorBindings).find((entry) => entry.advisorAgentId === key);
  const maxCalls = binding ? resolveAdvisorPolicy(binding.advisorPolicy).limits.maxCalls : 1;
  if (budget.active.has(key) || (budget.counts.get(key) ?? 0) >= maxCalls) unsupported('duplicate_child');
  if (budget.attempts >= budget.maxCount) unsupported('child_count_limit');
  if (budget.active.size >= budget.maxConcurrent) unsupported('child_concurrency_limit');
  budget.attempts++;
  budget.counts.set(key, (budget.counts.get(key) ?? 0) + 1);
  budget.active.add(key);
  let stream: AsyncGenerator<ChildEvent, T> | undefined;
  let complete = false;
  try {
    stream = execute();
    let next = await stream.next();
    while (!next.done) {
      input.abortSignal?.throwIfAborted();
      await input.onEvent?.(next.value);
      next = await stream.next();
    }
    complete = true;
    budget.completed.add(key);
    return next.value;
  } finally {
    budget.active.delete(key);
    if (!complete) await stream?.return(undefined as T);
  }
}

/** Multiplex progress only; the existing child runtime owns execution and cancellation. */
async function* streamChildResult<T>(input: ClosedChildToolsInput, signal: AbortSignal | undefined, run: (scoped: ClosedChildToolsInput) => Promise<T>) {
  const controller = new AbortController();
  const signals = [controller.signal, signal, input.abortSignal].filter((item): item is AbortSignal => Boolean(item));
  let cancelled = false;
  const output = new ReadableStream<{ subagentEvent: ChildEvent } | T>({
    start(sink) {
      const emit = async (event: ChildEvent) => {
        if (cancelled) return;
        await input.onEvent?.(event);
        if (!cancelled) sink.enqueue({ subagentEvent: event });
      };
      void run({
        ...input,
        abortSignal: AbortSignal.any(signals),
        onEvent: emit,
      }).then(
        (result) => {
          if (!cancelled) {
            sink.enqueue(result);
            sink.close();
          }
        },
        (error) => {
          if (!cancelled) sink.error(error);
        },
      );
    },
    cancel() {
      cancelled = true;
      controller.abort();
    },
  });
  try {
    for await (const result of output) yield result;
  } finally {
    cancelled = true;
    controller.abort();
  }
}

async function callNamed(input: ClosedChildToolsInput, name: string, binding: AdvisorBinding) {
  input.abortSignal?.throwIfAborted();
  const live = (await input.refreshAdvisorBindings())[name];
  if (live?.advisorAgentId !== binding.advisorAgentId) unsupported('child_permission_revoked');
  const current = await input.loadAdvisor(binding.advisorAgentId);
  if (binding.policyFingerprint !== undefined && childFingerprint(current) !== binding.policyFingerprint) unsupported('child_plan_changed');
  const denied = childDeniedEngines(input.parentAgent, input.executionContext?.ancestorDeniedEngines);
  const child = snapshotChildAgent(current, denied);
  const target: AgentActionTarget = {
    id: child.id,
    engineIds: (child.resolvedExecutionSequence ?? []).map((entry) => entry.id),
    toolIds: (child.toolCallPermissions ?? []).flatMap((permission) => (permission.toolId ? [permission.toolId] : [])),
    hookOwnerId: child.id,
    harness: {
      toolUseMode: child.toolUseMode,
      skillUseMode: child.skillUseMode,
      mcpUseMode: child.mcpUseMode,
      deniedEngines: denied,
    },
  };
  const adapter = new AgentActionAdapter(
    { find: async (id) => (id === target.id ? target : null) },
    {
      run: async ({ parentRunId, signal }) => {
        const stream = input.advisorExecutor.consultAdvisorStream({
          callerAgent: input.parentAgent,
          advisorRef: { id: current.id },
          question: input.goal,
          depth: input.depth + 1,
          userSettings: input.userSettings,
          executionContext: {
            ...input.executionContext,
            parentAgentId: input.parentAgent.id,
            agentPath: [...(input.executionContext?.agentPath ?? [input.parentAgent.id]), current.id],
          },
          abortSignal: signal,
        });
        try {
          let next = await stream.next();
          while (!next.done) {
            signal?.throwIfAborted();
            await input.onEvent?.(next.value);
            next = await stream.next();
          }
          signal?.throwIfAborted();
          return { runId: `${parentRunId}:${current.id}`, output: next.value };
        } finally {
          await stream.return(undefined as never);
        }
      },
    },
    { assert: () => undefined },
    input.maxDepth ?? 3,
  );
  return executeBounded(input, current.id, async function* () {
    const result = await adapter.execute({
      agentId: current.id,
      prompt: input.goal,
      parentRunId: input.executionContext?.generationRunId ?? input.parentAgent.id,
      path: input.executionContext?.agentPath ?? [input.parentAgent.id],
      signal: input.abortSignal,
    });
    return {
      ...(result.output as { text: string }),
      agentId: result.agentId,
      parentRunId: result.parentRunId,
      runId: result.runId,
    };
  });
}

/** Materializes finite missions as executable SDK tools; no generated plan or instructions. */
export async function buildClosedChildTools(input: ClosedChildToolsInput): Promise<ToolSet> {
  if (!input.goal.trim() || input.depth + 1 >= (input.maxDepth ?? 3)) return {};
  const { jsonSchema } = await loadAiRuntime();
  const tools: ToolSet = {};
  const eligible: Bindings = {};
  const denied = childDeniedEngines(input.parentAgent, input.executionContext?.ancestorDeniedEngines);
  for (const [name, binding] of Object.entries(input.advisorBindings)) {
    const advisor = await input.loadAdvisor(binding.advisorAgentId);
    if (advisor.id === input.parentAgent.id) continue;
    snapshotChildAgent(advisor, denied);
    const scopedBinding = {
      ...binding,
      policyFingerprint: childFingerprint(advisor),
    };
    eligible[name] = scopedBinding;
    tools[name] = {
      description: `Delegate the exact current mission to ${binding.advisorName}, using its configured engine and authorized binding.`,
      inputSchema: jsonSchema<{ question: string }>({
        type: 'object',
        properties: { question: { type: 'string', const: input.goal } },
        required: ['question'],
        additionalProperties: false,
      }),
      execute: async function* ({ question }, options) {
        if (question !== input.goal) unsupported('open_child_mission');
        yield* streamChildResult(input, options.abortSignal, (scoped) => callNamed(scoped, name, scopedBinding));
      },
    };
  }
  if (Object.keys(eligible).length) {
    const candidates = [...new Set(Object.values(eligible).map((binding) => binding.advisorAgentId))];
    tools[CLOSED_DELEGATION_TOOL_NAME] = {
      description: 'Execute the runtime-selected closed child plan with the exact current mission.',
      inputSchema: jsonSchema<SubagentRoutingPlan>({
        type: 'object',
        properties: {
          agentIds: {
            type: 'array',
            items: { type: 'string', enum: candidates },
            minItems: 1,
            maxItems: Math.min(candidates.length, input.budget.maxCount),
            uniqueItems: true,
          },
          strategy: { type: 'string', enum: ['parallel', 'sequential'] },
          count: {
            type: 'integer',
            minimum: 1,
            maximum: Math.min(candidates.length, input.budget.maxCount),
          },
        },
        required: ['agentIds', 'strategy', 'count'],
        additionalProperties: false,
      }),
      execute: async function* (plan, options) {
        if (
          !Array.isArray(plan.agentIds) ||
          !plan.agentIds.length ||
          plan.agentIds.length !== plan.count ||
          new Set(plan.agentIds).size !== plan.count ||
          plan.agentIds.some((id) => !candidates.includes(id)) ||
          !['parallel', 'sequential'].includes(plan.strategy)
        )
          unsupported('invalid_child_plan');
        if (plan.count + input.budget.attempts > input.budget.maxCount) unsupported('child_count_limit');
        if (plan.strategy === 'parallel' && plan.count + input.budget.active.size > input.budget.maxConcurrent) unsupported('child_concurrency_limit');
        // Validate every current grant and policy before the first child creates effects.
        const live = await input.refreshAdvisorBindings();
        const selected = await Promise.all(
          plan.agentIds.map(async (id) => {
            const entry = Object.entries(eligible).find(([, binding]) => binding.advisorAgentId === id);
            if (!entry || live[entry[0]]?.advisorAgentId !== id) unsupported('child_permission_revoked');
            if (input.budget.active.has(id) || (input.budget.counts.get(id) ?? 0) >= resolveAdvisorPolicy(entry[1].advisorPolicy).limits.maxCalls)
              unsupported('duplicate_child');
            const child = await input.loadAdvisor(id);
            if (childFingerprint(child) !== entry[1].policyFingerprint) unsupported('child_plan_changed');
            snapshotChildAgent(child, denied);
            return entry;
          }),
        );
        yield* streamChildResult(input, options.abortSignal, async (scoped) => {
          const run = async ([name, binding]: [string, AdvisorBinding]) => ({
            agentId: binding.advisorAgentId,
            result: await callNamed(scoped, name, binding),
          });
          const results = plan.strategy === 'parallel' ? await Promise.all(selected.map(run)) : [];
          if (plan.strategy === 'sequential') for (const entry of selected) results.push(await run(entry));
          return {
            text: results.map(({ result }) => result.text).join('\n\n'),
            children: results,
          };
        });
      },
    };
    closedDelegationExecutors.add(tools[CLOSED_DELEGATION_TOOL_NAME]);
  }
  const dynamic = input.dynamic;
  if (dynamic) {
    const prompt = input.goal;
    const systemPrompt = input.parentAgent.systemPrompt ?? '';
    tools.spawn_subagent = {
      description: 'Delegate the exact current mission to an anonymous worker with inherited runtime bounds.',
      inputSchema: jsonSchema<{ prompt: string; systemPrompt: string }>({
        type: 'object',
        properties: {
          prompt: { type: 'string', const: prompt },
          systemPrompt: { type: 'string', const: systemPrompt },
        },
        required: ['prompt', 'systemPrompt'],
        additionalProperties: false,
      }),
      execute: async function* (args, options) {
        if (args.prompt !== prompt || args.systemPrompt !== systemPrompt) unsupported('open_child_mission');
        if (!(await dynamic.isStillPermitted())) unsupported('child_permission_revoked');
        yield* streamChildResult(input, options.abortSignal, (scoped) =>
          executeBounded(scoped, `dynamic:${input.parentAgent.id}`, () =>
            dynamic.executor.executeSubagentStream({
              parentAgent: input.parentAgent,
              model: dynamic.model,
              prompt,
              systemPrompt,
              depth: input.depth + 1,
              userSettings: input.userSettings,
              executionContext: input.executionContext,
              abortSignal: scoped.abortSignal,
            }),
          ),
        );
      },
    };
  }
  return tools;
}

export function resolveClosedDelegation(plan: SubagentRoutingPlan | undefined, tools: ToolSet) {
  const tool = tools[CLOSED_DELEGATION_TOOL_NAME];
  if (!plan || !tool?.execute || !closedDelegationExecutors.has(tool)) return undefined;
  return {
    kind: 'tool' as const,
    toolName: CLOSED_DELEGATION_TOOL_NAME,
    input: {
      agentIds: [...plan.agentIds],
      strategy: plan.strategy,
      count: plan.count,
    },
  };
}
