import { randomUUID } from 'node:crypto';
import type { ActionCandidate, ActionSurface } from '@/server/shared/types/action-surface';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { ActionSurfaceRuntime } from '../../domain/action-surface/action-surface-runtime';
import { hasSuccessfulAdvisorTransfer, hasSuccessfulTaskHandoff } from '../../domain/services/task-control-tool-result';

export type SurfaceDecisionOption = { id: string; description: string };
export type SurfaceSystemTwoPort = {
  choose(surface: ActionSurface, options: SurfaceDecisionOption[], results: unknown[]): Promise<string>;
  generate(action: ActionCandidate, results: unknown[]): Promise<Record<string, unknown>>;
  requireAction?: boolean;
  deferExecution?: (action: ActionCandidate) => boolean;
  respond(results: unknown[]): AsyncGenerator<MessageStreamChunk, void, unknown>;
};

/** The only decision is a choice. Content production follows an already selected action. */
export async function* runSurfaceSystemTwo(
  runtime: ActionSurfaceRuntime,
  port: SurfaceSystemTwoPort,
  options: { maxSteps?: number; signal?: AbortSignal } = {},
): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
  const { maxSteps, signal } = options;
  const parts: MessageStreamChunk[] = [];
  const results: unknown[] = [];
  let text = '';
  let finishReason = 'step_limit';
  let traceOffset = 0;
  function* traces(): Generator<MessageStreamChunk> {
    for (const payload of runtime.trace.slice(traceOffset)) yield { type: 'action-surface', eventId: randomUUID(), payload };
    traceOffset = runtime.trace.length;
  }
  const record = (part: MessageStreamChunk) => {
    parts.push({ ...part, occurredAt: new Date().toISOString() });
    if (part.type === 'text-delta') text += part.text;
    return part;
  };
  for (let step = 0; maxSteps === undefined || step < maxSteps; step++) {
    if (signal?.aborted) {
      finishReason = 'cancelled';
      break;
    }
    const surface = await runtime.discover();
    for (const part of traces()) yield record(part);
    const options = [
      ...surface.actions.map((action) => ({ id: action.id, description: `${action.label}: ${action.description}` })),
      ...(port.requireAction ? [] : [{ id: 'finish', description: 'Respond using the available observations, or explain why the task cannot proceed.' }]),
    ];
    if (!options.length) throw new Error('ACTION_REQUIRED_UNAVAILABLE');
    const choice = await port.choose(surface, options, results);
    if (!options.some((option) => option.id === choice)) throw new Error('ACTION_CHOICE_INVALID');
    if (choice === 'finish') {
      finishReason = 'stop';
      break;
    }
    const action = surface.actions.find((candidate) => candidate.id === choice);
    if (!action) throw new Error('ACTION_CHOICE_INVALID');
    yield record({
      type: 'action-surface',
      eventId: randomUUID(),
      payload: { phase: 'choice', at: new Date().toISOString(), actionId: choice, detail: { surfaceVersion: surface.version } },
    });
    const toolCallId = randomUUID();
    let fields: Record<string, unknown> = {};
    try {
      if (Object.keys(action.generatedFields).length) {
        yield record({
          type: 'action-surface',
          eventId: randomUUID(),
          payload: {
            phase: 'generate',
            at: new Date().toISOString(),
            actionId: choice,
            detail: { fields: Object.keys(action.generatedFields), status: 'started' },
          },
        });
        fields = await port.generate(action, results);
      }
      const prepared = await runtime.validate(choice, fields, surface.version);
      yield record({ type: 'tool-call', toolCallId, toolName: action.toolName ?? action.id, input: prepared.args });
      if (port.deferExecution?.(action)) {
        finishReason = 'delegated';
        break;
      }
      const result = await runtime.execute(choice, fields, surface.version, toolCallId);
      results.push(result);
      for (const part of traces()) yield record(part);
      yield record(
        result.success
          ? { type: 'tool-result', toolCallId, toolName: action.toolName ?? action.id, output: result.result }
          : { type: 'tool-error', toolCallId, toolName: action.toolName ?? action.id, error: result.error ?? result.result },
      );
      if (result.uncertain) {
        finishReason = 'execution_uncertain';
        break;
      }
      const steps = [
        {
          toolCalls: [{ toolCallId, toolName: action.toolName ?? action.id }],
          toolResults: [{ toolCallId, toolName: action.toolName ?? action.id, output: result.result }],
        },
      ];
      if (result.success && (hasSuccessfulTaskHandoff({ steps }) || hasSuccessfulAdvisorTransfer({ steps }))) {
        finishReason = 'handoff';
        break;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'ACTION_EXECUTION_FAILED';
      results.push({ actionId: choice, error: message });
      for (const part of traces()) yield record(part);
      yield record({
        type: 'action-surface',
        eventId: randomUUID(),
        payload: { phase: 'result', at: new Date().toISOString(), actionId: choice, detail: { error: message } },
      });
      yield record({ type: 'tool-error', toolCallId, toolName: action.toolName ?? action.id, error: message });
    }
  }
  if (!['cancelled', 'delegated', 'handoff'].includes(finishReason)) for await (const part of port.respond(results)) yield record(part);
  yield record({ type: 'finish', finishReason });
  return { text, streamParts: parts, finishReason, providerMetadata: { actionSurface: { trace: runtime.trace } } };
}
