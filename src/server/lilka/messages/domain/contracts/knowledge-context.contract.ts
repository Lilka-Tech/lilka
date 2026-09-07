import type { UUID } from '@/server/shared/types/uuid';
import type { KnowledgeCitationReference } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { validateKnowledgeResponse } from '@/server/lilka/knowledge-labs/domain/services/knowledge-citation-validation';
export type PreparedKnowledgeContext = {
  context: string;
  citations: KnowledgeCitationReference[];
};
type ContextInput = { agentId: UUID; projectId?: UUID | null; query: string };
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
