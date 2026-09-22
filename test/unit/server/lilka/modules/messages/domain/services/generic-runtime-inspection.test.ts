import { describe, expect, it } from "bun:test";
import { AgentRuntimeInspector } from "@/server/lilka/agents/application/services/agent-runtime-inspection.service";
import { ClosedConversationSessionService } from "@/server/lilka/messages/domain/services/closed-conversation-session.service";

const agent = {
  id: "agent-1",
  scopeProjectId: "project-1",
  injectMemoryContext: true,
  injectKnowledgeContext: false,
  resolvedExecutionSequence: [
    {
      type: "model",
      id: "model-1",
      entity: {
        name: "Primary",
        supportsStreaming: true,
        supportsTools: true,
        apiKey: "secret",
      },
    },
    {
      type: "acp",
      id: "acp-1",
      entity: { name: "Fallback", command: "protected" },
    },
  ],
} as any;

describe("generic Agent runtime inspection", () => {
  it("reports the ordered Engine plan and fallback without topology authority", async () => {
    const inspector = new AgentRuntimeInspector();
    const result = await inspector.inspect({ agent, projectId: "project-1" });
    expect(result.operations.map(({ engine }) => engine?.ref)).toEqual([
      "model-1",
      "acp-1",
    ]);
    expect(result.operations[0]?.fallbackOn).toEqual([
      "provider_error",
      "unsupported_capability",
    ]);
    expect(result.operations[1]?.fallbackOn).toEqual([]);
    expect(result.controller).toBe("generative");
  });

  it("redacts provider configuration from inspection output", async () => {
    const service = new ClosedConversationSessionService({
      queryAgentById: async () => agent,
    } as any);
    const result = await service.inspect({
      agentId: agent.id,
      projectId: agent.scopeProjectId,
    });
    expect(result.engines).toEqual([
      {
        type: "model",
        id: "model-1",
        name: "Primary",
        capabilities: ["stream", "tools"],
      },
      {
        type: "acp",
        id: "acp-1",
        name: "Fallback",
        capabilities: ["stream", "tools"],
      },
    ]);
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(JSON.stringify(result)).not.toContain("protected");
    expect(result.redacted).toBe(true);
  });

  it("captures a stable plan hash and changes it when Engine order changes", async () => {
    const service = new ClosedConversationSessionService({
      queryAgentById: async () => agent,
    } as any);
    const first = await service.effectivePlanHash(agent.id);
    const second = await service.effectivePlanHash(agent.id);
    const reversed = new ClosedConversationSessionService({
      queryAgentById: async () => ({
        ...agent,
        resolvedExecutionSequence: [
          ...agent.resolvedExecutionSequence,
        ].reverse(),
      }),
    } as any);
    expect(second).toBe(first);
    expect(await reversed.effectivePlanHash(agent.id)).not.toBe(first);
  });

  it("rejects inspection across Project ownership boundaries", async () => {
    await expect(
      new AgentRuntimeInspector().inspect({
        agent,
        projectId: "another-project",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
