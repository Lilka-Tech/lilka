import { resolveAgentPromptTemplate } from '@/server/shared/hooks/agent-prompt-template';

export interface AgentActionTarget {
  id: string;
  engineIds: string[];
  toolIds: string[];
  hookOwnerId: string;
  harness: Record<string, unknown>;
}
interface AgentLookup {
  find(id: string): Promise<AgentActionTarget | null>;
}
interface AgentRunner {
  run(input: { agent: AgentActionTarget; prompt: string; parentRunId: string; signal?: AbortSignal }): Promise<{ runId: string; output: unknown }>;
}
interface CapabilityGuard {
  assert(agent: AgentActionTarget): void | Promise<void>;
}

export class AgentActionAdapter {
  constructor(
    private readonly agents: AgentLookup,
    private readonly runner: AgentRunner,
    private readonly capabilities: CapabilityGuard,
    private readonly maxDepth = 8,
  ) {}
  async execute(input: {
    agentId: string;
    inputTemplate: string;
    event: { boundary: string; phase: string };
    parentRunId: string;
    path: readonly string[];
    signal?: AbortSignal;
  }) {
    if (input.signal?.aborted) throw new Error('HOOK_AGENT_ACTION_CANCELLED');
    if (input.path.includes(input.agentId) || input.path.length >= this.maxDepth)
      throw new Error(`HOOK_AGENT_RECURSION:${[...input.path, input.agentId].join('>')}`);
    const agent = await this.agents.find(input.agentId);
    if (!agent) throw new Error('HOOK_AGENT_NOT_FOUND');
    await this.capabilities.assert(agent);
    if (input.signal?.aborted) throw new Error('HOOK_AGENT_ACTION_CANCELLED');
    const prompt = resolveAgentPromptTemplate(input.inputTemplate, input.event);
    const result = await this.runner.run({ agent, prompt, parentRunId: input.parentRunId, signal: input.signal });
    return { ...result, agentId: agent.id, hookOwnerId: agent.hookOwnerId, parentRunId: input.parentRunId, path: [...input.path, agent.id] };
  }
}
