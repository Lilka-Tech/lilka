import type { ToolSet } from 'ai';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitiveOperationUnsupportedError } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-operation-error';
import { resolveExecutionStrategy } from '@/server/lilka/cognitive-runtime/domain/services/execution-strategy';
import type { SubagentRoutingPlan } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type { AdvisorStreamEvent, SubagentStreamEvent } from '@/server/shared/types/message-generation.type';
import type { AdvisorExecutorContract } from '../../domain/contracts/advisor-executor.contract';
import type { SubagentExecutionContext, SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import { childDeniedEngines, snapshotChildAgent } from './cognitive-child-stream';

export const CLOSED_DELEGATION_TOOL_NAME = 'cognitive_delegate';
const closedDelegationExecutors = new WeakSet<object>();
type AdvisorBinding = { advisorAgentId: string; advisorName: string };
type Bindings = Record<string, AdvisorBinding>;
type ChildEvent = AdvisorStreamEvent | SubagentStreamEvent;

/** Keep one instance for the complete run, including every tool/capability refresh. */
export function createClosedChildBudget(maxCount = 3, maxConcurrent = 3) {
  return { maxCount, maxConcurrent, attempts: 0, active: new Set<string>(), completed: new Set<string>() };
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
  dynamic?: { executor: SubagentExecutorContract; model: ModelEntity; isStillPermitted(): Promise<boolean> };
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
  if (budget.active.has(key) || budget.completed.has(key)) unsupported('duplicate_child');
  if (budget.attempts >= budget.maxCount) unsupported('child_count_limit');
  if (budget.active.size >= budget.maxConcurrent) unsupported('child_concurrency_limit');
  budget.attempts++;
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
      void run({ ...input, abortSignal: AbortSignal.any(signals), onEvent: emit }).then(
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
  if (resolveExecutionStrategy(current) !== ExecutionStrategy.SYSTEM_1_ONLY) unsupported('child_policy_changed');
  snapshotChildAgent(current, childDeniedEngines(input.parentAgent, input.executionContext?.ancestorDeniedEngines));
  return executeBounded(input, current.id, () =>
    input.advisorExecutor.consultAdvisorStream({
      callerAgent: input.parentAgent,
      advisorRef: { id: current.id },
      question: input.goal,
      depth: input.depth + 1,
      userSettings: input.userSettings,
      executionContext: input.executionContext,
      abortSignal: input.abortSignal,
    }),
  );
}

/** Materializes finite missions as executable SDK tools; no generated plan or instructions. */
export async function buildClosedChildTools(input: ClosedChildToolsInput): Promise<ToolSet> {
  if (!input.parentAgent.cognitivePolicy || resolveExecutionStrategy(input.parentAgent) !== ExecutionStrategy.SYSTEM_1_ONLY) return {};
  if (!input.goal.trim() || input.depth + 1 >= (input.maxDepth ?? 3)) return {};
  const { jsonSchema } = await loadAiRuntime();
  const tools: ToolSet = {};
  const eligible: Bindings = {};
  const denied = childDeniedEngines(input.parentAgent, input.executionContext?.ancestorDeniedEngines);
  for (const [name, binding] of Object.entries(input.advisorBindings)) {
    const advisor = await input.loadAdvisor(binding.advisorAgentId);
    if (advisor.id === input.parentAgent.id || resolveExecutionStrategy(advisor) !== ExecutionStrategy.SYSTEM_1_ONLY) continue;
    snapshotChildAgent(advisor, denied);
    eligible[name] = binding;
    tools[name] = {
      description: `Delegate the exact current mission to ${binding.advisorName}, using its own closed cognitive policy.`,
      inputSchema: jsonSchema<{ question: string }>({
        type: 'object',
        properties: { question: { type: 'string', const: input.goal } },
        required: ['question'],
        additionalProperties: false,
      }),
      execute: async function* ({ question }, options) {
        if (question !== input.goal) unsupported('open_child_mission');
        yield* streamChildResult(input, options.abortSignal, (scoped) => callNamed(scoped, name, binding));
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
          count: { type: 'integer', minimum: 1, maximum: Math.min(candidates.length, input.budget.maxCount) },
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
            if (input.budget.active.has(id) || input.budget.completed.has(id)) unsupported('duplicate_child');
            const child = await input.loadAdvisor(id);
            if (resolveExecutionStrategy(child) !== ExecutionStrategy.SYSTEM_1_ONLY) unsupported('child_policy_changed');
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
          return { text: results.map(({ result }) => result.text).join('\n\n'), children: results };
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
      description: 'Delegate the exact current mission to a closed worker with an inherited policy snapshot.',
      inputSchema: jsonSchema<{ prompt: string; systemPrompt: string }>({
        type: 'object',
        properties: { prompt: { type: 'string', const: prompt }, systemPrompt: { type: 'string', const: systemPrompt } },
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
  return { kind: 'tool' as const, toolName: CLOSED_DELEGATION_TOOL_NAME, input: { agentIds: [...plan.agentIds], strategy: plan.strategy, count: plan.count } };
}
