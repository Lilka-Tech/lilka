import type {
  ClosedAgentExecutorService,
  ClosedExecutionInput,
  ClosedExecutionResult,
} from "@/server/lilka/messages/domain/services/resumable-agent-executor.service";

export type AgentExecutorKind = "closed" | "generative" | "external";

export type AgentExecutionDispatchEvent =
  | { type: "execution-started"; controller: AgentExecutorKind }
  | {
      type: "closed-observation";
      index: number;
      observation: ClosedExecutionResult["observations"][number];
    }
  | {
      type: "execution-completed";
      controller: AgentExecutorKind;
      result: unknown;
    };

/** One abortable event path for every controller. Closed execution never resolves a language model. */
export async function* dispatchAgentExecution(
  input:
    | {
        controller: "closed";
        executor: ClosedAgentExecutorService;
        execution: ClosedExecutionInput;
      }
    | {
        controller: "generative" | "external";
        signal: AbortSignal;
        execute: () => AsyncIterable<unknown>;
      },
): AsyncGenerator<AgentExecutionDispatchEvent, unknown> {
  const signal =
    input.controller === "closed" ? input.execution.signal : input.signal;
  signal.throwIfAborted();
  yield { type: "execution-started", controller: input.controller };
  if (input.controller === "closed") {
    const result = await input.executor.execute(input.execution);
    for (const [index, observation] of result.observations.entries()) {
      signal.throwIfAborted();
      yield { type: "closed-observation", index, observation };
    }
    yield { type: "execution-completed", controller: "closed", result };
    return result;
  }
  const values: unknown[] = [];
  for await (const value of input.execute()) {
    signal.throwIfAborted();
    values.push(value);
  }
  const result = values.at(-1);
  yield { type: "execution-completed", controller: input.controller, result };
  return result;
}
