import type { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';

export type SubmittedProposal = { id: UUID; title: string };

export type SignalEvaluationToolSet = {
  tools: unknown;
  proposals: SubmittedProposal[];
};

export abstract class SignalEvaluationToolSetContract {
  abstract build(scopeType: MemoryScopeType, scopeId: UUID | null, signalId?: string | null): SignalEvaluationToolSet;
}
