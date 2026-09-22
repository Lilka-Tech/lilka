import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { validateKnowledgeResponse } from '@/server/lilka/knowledge-labs/domain/services/knowledge-citation-validation';
import type { KnowledgeCitationReference } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import type { UUID } from '@/server/shared/types/uuid';
export type PreparedKnowledgeContext = {
  context: string;
  citations: KnowledgeCitationReference[];
  /** Exact budgeted fragments from the renderer; optional for older adapters. */
  fragments?: {
    prefix: string;
    items: Array<{ chunkId: string; context: string }>;
  };
};
export type ContextInput = {
  agentId: UUID;
  projectId?: UUID | null;
  query: string;
  /** Optional resolved Agent metadata retained for context-provider compatibility. */
  agent?: AgentEntity;
  abortSignal?: AbortSignal;
  traceId?: string | null;
};
export abstract class KnowledgeContextContract {
  abstract buildContext(input: ContextInput): Promise<string>;
  async prepareContext(input: ContextInput): Promise<PreparedKnowledgeContext> {
    return { context: await this.buildContext(input), citations: [] };
  }
  validateResponse(prepared: PreparedKnowledgeContext, text: string) {
    return validateKnowledgeResponse(prepared.citations, text);
  }
}
export async function prepareKnowledgeContext(contract: KnowledgeContextContract | undefined, input: ContextInput): Promise<PreparedKnowledgeContext> {
  if (contract?.prepareContext) return contract.prepareContext(input);
  return {
    context: (await contract?.buildContext(input)) ?? '',
    citations: [],
  };
}
