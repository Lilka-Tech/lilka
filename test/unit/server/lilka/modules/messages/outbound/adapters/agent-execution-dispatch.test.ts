import { describe, expect, it } from "bun:test";
import { dispatchAgentExecution } from "@/server/lilka/messages/domain/services/agent-execution-dispatch";
import { ClosedAgentExecutorService } from "@/server/lilka/messages/domain/services/resumable-agent-executor.service";

async function collect(stream: AsyncGenerator<unknown, unknown>) {
  const events: unknown[] = [];
  let next = await stream.next();
  while (!next.done) {
    events.push(next.value);
    next = await stream.next();
  }
  return { events, result: next.value };
}

describe("dispatchAgentExecution", () => {
  it("streams a closed result and observations in original execution order without a language model", async () => {
    const signal = new AbortController().signal;
    let decisions = 0;
    const proposal = {
      id: "p1",
      capability: { kind: "tool", id: "read" },
      operation: "read",
      description: "read",
      inputSchemaHash: "s",
      resolvedArguments: {},
      unresolvedSlots: [],
      effect: "read",
      requiresConfirmation: false,
      provenance: {
        stateVersion: "v",
        catalogKey: "read",
        schemaVersion: "s",
        origin: "tool",
      },
    } as const;
    const execution = {
      runId: "r",
      effectivePolicyHash: "policy",
      signal,
      limits: { maxSteps: 3, maxEffects: 1, maxNoProgress: 1, timeoutMs: 1000 },
      buildStep: async () => ({
        proposals: [proposal],
        capabilitySetHash: "caps",
      }),
      decide: async () =>
        ++decisions === 1
          ? { action: "execute" as const, proposalId: "p1" }
          : { action: "done" as const },
      resolveArguments: async () => ({ arguments: {} }),
      guardEffect: async () => ({ allowed: true as const, fingerprint: "fp" }),
      executeEffect: async () => ({ ok: true as const, value: "ticket-1" }),
    };
    const output = await collect(
      dispatchAgentExecution({
        controller: "closed",
        executor: new ClosedAgentExecutorService(),
        execution,
      }),
    );
    expect(output.events.map((event: any) => event.type)).toEqual([
      "execution-started",
      "closed-observation",
      "execution-completed",
    ]);
    expect((output.events[1] as any).observation.value).toBe("ticket-1");
    expect((output.result as any).status).toBe("completed");
  });

  it.each(["generative", "external"] as const)(
    "preserves the %s path through the same ordered event contract",
    async (controller) => {
      const output = await collect(
        dispatchAgentExecution({
          controller,
          signal: new AbortController().signal,
          execute: async function* () {
            yield "first";
            yield "last";
          },
        }),
      );
      expect(output.events).toEqual([
        { type: "execution-started", controller },
        { type: "execution-completed", controller, result: "last" },
      ]);
      expect(output.result).toBe("last");
    },
  );

  it("uses the shared abort signal before dispatch", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      collect(
        dispatchAgentExecution({
          controller: "generative",
          signal: controller.signal,
          execute: async function* () {
            yield "never";
          },
        }),
      ),
    ).rejects.toThrow();
  });
});
