import { describe, expect, it } from "bun:test";
import { ClosedAgentExecutorService } from "@/server/lilka/messages/domain/services/resumable-agent-executor.service";

const proposal = {
  id: "proposal:tool:read",
  capability: { kind: "tool", id: "tool:read" },
  operation: "read",
  description: "read",
  inputSchemaHash: "schema",
  resolvedArguments: {},
  unresolvedSlots: [],
  effect: "read",
  requiresConfirmation: false,
  provenance: {
    stateVersion: "s1",
    catalogKey: "tool:read",
    schemaVersion: "schema",
    origin: "internal",
  },
} as const;

async function run(overrides: Record<string, unknown> = {}) {
  let decisions = 0;
  return new ClosedAgentExecutorService().execute({
    runId: "run-1",
    effectivePolicyHash: "policy",
    signal: new AbortController().signal,
    limits: { maxSteps: 5, maxEffects: 2, maxNoProgress: 1, timeoutMs: 1000 },
    buildStep: async () => ({
      proposals: [proposal],
      capabilitySetHash: "caps",
    }),
    decide: async () =>
      ++decisions === 1
        ? {
            action: "execute" as const,
            proposalId: proposal.id,
            decision: { kind: "choice", selectedId: proposal.id },
          }
        : { action: "done" as const },
    resolveArguments: async () => ({ arguments: {} }),
    guardEffect: async () => ({ allowed: true as const, fingerprint: "fp-1" }),
    executeEffect: async () => ({
      ok: true,
      value: { tickets: 2 },
      evidence: ["jira:1"],
    }),
    ...overrides,
  } as any);
}

describe("ClosedAgentExecutorService", () => {
  it("coordinates decision, effect, observation and DONE without a generative invocation", async () => {
    const result = await run();
    expect(result.status).toBe("completed");
    expect(result.observations).toEqual([
      {
        id: "observation:1",
        proposalId: proposal.id,
        capability: proposal.capability,
        arguments: {},
        resolvedArguments: {},
        ok: true,
        value: { tickets: 2 },
        evidence: ["jira:1"],
      },
    ]);
    expect(result.generativeInvocations).toBe(0);
    expect(result.steps).toBe(2);
    expect(result.effects).toBe(1);
    expect(result.completedEffectFingerprints).toEqual(["fp-1"]);
  });

  it("suspends with a typed input request before any effect", async () => {
    const result = await run({
      resolveArguments: async () => ({
        arguments: {},
        missingInput: { requestId: "r1", schema: { type: "object" } },
      }),
    });
    expect(result).toMatchObject({
      status: "waiting_input",
      stopReason: "input_required",
      effects: 0,
      inputRequest: { requestId: "r1" },
    });
  });

  it("rejects unbounded loops before any decision or effect (S1OA-20)", async () => {
    for (const limits of [
      { maxSteps: Infinity, maxEffects: 2, maxNoProgress: 1, timeoutMs: 1000 },
      { maxSteps: 5, maxEffects: 2, maxNoProgress: 1, timeoutMs: Infinity },
    ])
      expect(await run({ limits })).toMatchObject({
        status: "failed",
        stopReason: "unbounded_loop",
        effects: 0,
        steps: 0,
        observations: [],
      });
  });
  it("preserves a provider failure as a typed operational result rather than a generation error (S1OA-24)", async () => {
    const result = await run({
      decide: async () => {
        throw new Error("laya_http_503");
      },
    });
    expect(result).toMatchObject({
      status: "failed",
      stopReason: "laya_http_503",
      effects: 0,
      observations: [],
    });
    expect(result.trace.at(-1)).toMatchObject({
      kind: "stop",
      outcome: "laya_http_503",
    });
  });

  it("rejects direct or indirect generative invocation accounting", async () => {
    const result = await run({
      decide: async () => ({ action: "done", generativeInvocations: 1 }),
    });
    expect(result).toMatchObject({
      status: "failed",
      stopReason: "generative_invocation_forbidden",
      generativeInvocations: 1,
      effects: 0,
    });
  });

  it("stops deterministically on step, effect and no-progress budgets", async () => {
    const decide = async () => ({
      action: "execute" as const,
      proposalId: proposal.id,
    });
    expect(
      (
        await run({
          limits: {
            maxSteps: 1,
            maxEffects: 3,
            maxNoProgress: 2,
            timeoutMs: 1000,
          },
          decide,
        })
      ).stopReason,
    ).toBe("step_budget_exceeded");
    expect(
      (
        await run({
          limits: {
            maxSteps: 3,
            maxEffects: 0,
            maxNoProgress: 2,
            timeoutMs: 1000,
          },
          decide,
        })
      ).stopReason,
    ).toBe("effect_budget_exceeded");
    expect(
      (
        await run({
          limits: {
            maxSteps: 4,
            maxEffects: 3,
            maxNoProgress: 0,
            timeoutMs: 1000,
          },
          decide,
        })
      ).stopReason,
    ).toBe("no_progress");
  });

  it("stops on cancellation and timeout with inspectable partial state", async () => {
    const controller = new AbortController();
    controller.abort();
    expect((await run({ signal: controller.signal })).stopReason).toBe(
      "cancelled",
    );
    const timed = await run({
      limits: { maxSteps: 2, maxEffects: 1, maxNoProgress: 1, timeoutMs: 5 },
      buildStep: () => new Promise(() => {}),
    });
    expect(timed).toMatchObject({
      status: "partial",
      stopReason: "timeout",
      observations: [],
    });
  });

  it("records failed effects as observations and never marks their fingerprint completed", async () => {
    const result = await run({
      executeEffect: async () => ({
        ok: false,
        error: "offline",
        evidence: ["mcp:jira"],
      }),
    });
    expect(result.observations[0]).toMatchObject({
      ok: false,
      error: "offline",
      evidence: ["mcp:jira"],
    });
    expect(result.completedEffectFingerprints).toEqual([]);
  });
});
