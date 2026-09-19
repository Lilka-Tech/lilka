import type { ToolSet } from 'ai';
import { CognitiveOperationUnsupportedError } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-operation-error';
import type { WorkflowTransitionCandidate, WorkflowTransitionPlan } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { type ValidateSendTaskRouteInput, validateSendTaskRoute } from '../../domain/services/send-task-route-validation';

export type ClosedWorkflowContext = Omit<ValidateSendTaskRouteInput, 'targetStepId' | 'label'>;
const closedWorkflowExecutors = new WeakSet<object>();
function routeInput(context: ClosedWorkflowContext, goal: string, targetStepId: string) {
  const label = targetStepId === context.failStepId ? ('falha' as const) : targetStepId === context.finalStepId ? ('concluído' as const) : undefined;
  const validation = validateSendTaskRoute({ ...context, targetStepId, label });
  if (!validation.success) throw new CognitiveOperationUnsupportedError('workflow_transition', validation.code);
  // An empty explicit candidate list never grants every catalog entry.
  if (!context.allowedNextStepIds?.includes(validation.resolvedStepId))
    throw new CognitiveOperationUnsupportedError('workflow_transition', 'transition_not_offered');
  return { instruction: goal, targetStepId: validation.resolvedStepId, ...(label ? { label } : {}) };
}

export function closedWorkflowCandidates(context: ClosedWorkflowContext): WorkflowTransitionCandidate[] {
  return [...new Set(context.allowedNextStepIds ?? [])].flatMap((id) => {
    try {
      routeInput(context, '', id);
      return [{ kind: 'CONTINUE' as const, targetStepId: id, label: context.catalog.find((entry) => entry.id === id)?.name ?? id }];
    } catch {
      return [];
    }
  });
}

/** Narrows an existing send_task executor to finite runtime facts, never replaces its validation. */
export async function closeWorkflowTool(input: {
  tool: ToolSet[string] | undefined;
  goal: string;
  context: ClosedWorkflowContext;
  /** Reload the current step and actual granted executor before executing a selected transition. */
  refresh(): Promise<{ context: ClosedWorkflowContext; tool: ToolSet[string] | undefined }>;
}): Promise<ToolSet[string] | undefined> {
  if (!input.tool?.execute || !input.goal.trim()) return undefined;
  const candidates = closedWorkflowCandidates(input.context);
  if (!candidates.length) return undefined;
  const { jsonSchema } = await loadAiRuntime();
  const tool: ToolSet[string] = {
    ...input.tool,
    description: `${input.tool.description ?? 'Move the current Agency task.'} Closed transitions preserve the exact current instruction; the final destination uses concluído and the failure destination uses falha.`,
    inputSchema: jsonSchema<{ instruction: string; targetStepId: string }>({
      type: 'object',
      properties: {
        instruction: { type: 'string', const: input.goal },
        targetStepId: { type: 'string', enum: candidates.flatMap((candidate) => (candidate.targetStepId ? [candidate.targetStepId] : [])) },
      },
      required: ['instruction', 'targetStepId'],
      additionalProperties: false,
    }),
    execute: async (args, options) => {
      options.abortSignal?.throwIfAborted();
      if (args.instruction !== input.goal) throw new CognitiveOperationUnsupportedError('workflow_transition', 'open_transition_instruction');
      if (!candidates.some((candidate) => candidate.targetStepId === args.targetStepId))
        throw new CognitiveOperationUnsupportedError('workflow_transition', 'transition_not_offered');
      const live = await input.refresh();
      if (!live.tool?.execute || closedWorkflowExecutors.has(live.tool))
        throw new CognitiveOperationUnsupportedError('workflow_transition', 'transition_executor_unavailable');
      const validated = routeInput(live.context, input.goal, args.targetStepId);
      return live.tool.execute(validated, options);
    },
  };
  closedWorkflowExecutors.add(tool);
  return tool;
}

export function resolveClosedWorkflow(plan: WorkflowTransitionPlan | undefined, tools: ToolSet, goal: string, context: ClosedWorkflowContext) {
  const tool = tools.send_task;
  if (!plan || !tool?.execute || !closedWorkflowExecutors.has(tool)) return undefined;
  if (!['CONTINUE', 'LOOPBACK', 'RETRY', 'DONE'].includes(plan.kind)) return undefined;
  const target = plan.targetStepId ?? (plan.kind === 'DONE' ? context.finalStepId : undefined);
  if (!target) return undefined;
  const validated = routeInput(context, goal, target);
  return { kind: 'tool' as const, toolName: 'send_task', input: { instruction: validated.instruction, targetStepId: validated.targetStepId } };
}
