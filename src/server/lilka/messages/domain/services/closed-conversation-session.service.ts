import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { AgentContract } from "../contracts/agent.contract";
import type {
  ClosedConversationExecutionSession,
  ClosedExecutionCheckpoint,
  StartConversationGenerationInput,
} from "../types/closed-conversation-execution.types";

type InspectionRequest = {
  agentId: string;
  projectId?: string;
  userPrompt?: string;
};

/** Resolves the immutable Engine plan used by explicitly resumable executions. */
@Injectable()
export class ClosedConversationSessionService {
  constructor(private readonly agents: AgentContract) {}

  async create(
    _input: StartConversationGenerationInput,
    _checkpoint?: ClosedExecutionCheckpoint,
  ): Promise<ClosedConversationExecutionSession | null> {
    return null;
  }

  async effectivePolicyHash(agentId: string): Promise<string> {
    return this.effectivePlanHash(agentId);
  }

  async effectivePlanHash(agentId: string): Promise<string> {
    const agent = await this.agents.queryAgentById(agentId);
    return hashPlan(
      (agent.resolvedExecutionSequence ?? []).map(({ type, id }) => ({
        type,
        id,
      })),
    );
  }

  async inspectCapabilities(request: InspectionRequest) {
    return this.inspect(request);
  }

  async inspect(request: InspectionRequest) {
    const agent = await this.agents.queryAgentById(request.agentId);
    const engines = (agent.resolvedExecutionSequence ?? []).map(
      ({ type, id, entity }) => ({
        type,
        id,
        name: typeof entity?.name === "string" ? entity.name : id,
        capabilities: engineCapabilities(type, entity),
      }),
    );
    const effectivePlanHash = hashPlan(
      engines.map(({ type, id }) => ({ type, id })),
    );
    return {
      agentId: agent.id,
      effectivePlanHash,
      capabilitySetHash: hashPlan(
        engines.map(({ type, id, capabilities }) => ({
          type,
          id,
          capabilities,
        })),
      ),
      engines,
      hookTrace: [],
      redacted: true,
    };
  }
}

function engineCapabilities(type: "model" | "acp", entity: any): string[] {
  if (type === "acp") return ["stream", "tools"];
  return [
    ...(entity?.supportsStreaming === false ? [] : ["stream"]),
    ...(entity?.supportsTools === false ? [] : ["tools"]),
  ];
}

function hashPlan(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
