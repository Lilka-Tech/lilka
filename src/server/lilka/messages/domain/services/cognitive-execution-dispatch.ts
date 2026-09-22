import type {
  ClosedAgentExecutorService,
  ClosedExecutionInput,
  ClosedExecutionResult,
} from '@/server/lilka/cognitive-runtime/application/services/closed-agent-executor.service';

export type CognitiveControllerKind = 'closed' | 'generative' | 'external';

export type CognitiveExecutionDispatchEvent =
  | { type: 'execution-started'; controller: CognitiveControllerKind }
  | { type: 'closed-observation'; index: number; observation: ClosedExecutionResult['observations'][number] }
  | { type: 'execution-completed'; controller: CognitiveControllerKind; result: unknown };

/** One abortable event path for every controller. Closed execution never resolves a language model. */
export async function* dispatchCognitiveExecution(
  input:
    | { controller: 'closed'; executor: ClosedAgentExecutorService; execution: ClosedExecutionInput }
    | { controller: 'generative' | 'external'; signal: AbortSignal; execute: () => AsyncIterable<unknown> },
): AsyncGenerator<CognitiveExecutionDispatchEvent, unknown> {
  const signal = input.controller === 'closed' ? input.execution.signal : input.signal;
  signal.throwIfAborted();
  yield { type: 'execution-started', controller: input.controller };
  if (input.controller === 'closed') {
    const result = await input.executor.execute(input.execution);
    for (const [index, observation] of result.observations.entries()) {
      signal.throwIfAborted();
      yield { type: 'closed-observation', index, observation };
    }
    yield { type: 'execution-completed', controller: 'closed', result };
    return result;
  }
  const values: unknown[] = [];
  for await (const value of input.execute()) {
    signal.throwIfAborted();
    values.push(value);
  }
  const result = values.at(-1);
  yield { type: 'execution-completed', controller: input.controller, result };
  return result;
}
