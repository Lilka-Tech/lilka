import type { UUID } from '@/server/shared/types/uuid';
import type { ConversationGenerationRunEntity } from '../entities/conversation-generation-run.entity';
import type { ConversationExecutorKind, ConversationGenerationStatus } from '../types/conversation-generation.types';

export type ConversationGenerationRunUpsert = {
  id: UUID;
  conversationId?: UUID | null;
  agentId: UUID;
  status: ConversationGenerationStatus;
  startedAt: string;
  completedAt?: string | null;
  error?: string | null;
  errorCode?: string | null;
  canResend?: boolean;
  interruptedBackend?: string | null;
  interruptionTimeoutMs?: number | null;
  executorKind?: ConversationExecutorKind;
  effectivePolicyHash?: string | null;
  capabilitySetHash?: string | null;
  policySnapshotVersion?: number | null;
  checkpointVersion?: number | null;
  waitingRequestId?: string | null;
  checkpointId?: string | null;
  stepCount?: number;
  effectCount?: number;
  closedCheckpoint?: Record<string, unknown> | null;
  closedTrace?: Array<Record<string, unknown>>;
};

export abstract class ConversationGenerationRunRepository {
  abstract claimClosedCheckpoint(id: UUID, expectedVersion: number, checkpoint: Record<string, unknown>): Promise<boolean>;
  findClosedResumeById(id: UUID) {
    return this.findById(id);
  }
  findMetadataById(id: UUID) {
    return this.findById(id);
  }
  findLatestMetadataByConversationId(id: UUID) {
    return this.findLatestByConversationId(id);
  }
  findActiveMetadataByConversationId(id: UUID) {
    return this.findActiveByConversationId(id);
  }
  abstract findById(id: UUID): Promise<ConversationGenerationRunEntity | null>;
  abstract findActiveByConversationId(conversationId: UUID): Promise<ConversationGenerationRunEntity | null>;
  abstract findLatestByConversationId(conversationId: UUID): Promise<ConversationGenerationRunEntity | null>;
  abstract findByStatuses(statuses: ConversationGenerationStatus[]): Promise<ConversationGenerationRunEntity[]>;
  abstract findRecentByAgentId(agentId: UUID, options?: { projectId?: UUID; limit?: number }): Promise<ConversationGenerationRunEntity[]>;
  abstract upsert(data: ConversationGenerationRunUpsert): Promise<ConversationGenerationRunEntity>;
  abstract update(
    id: UUID,
    data: Partial<
      Pick<
        ConversationGenerationRunUpsert,
        | 'conversationId'
        | 'status'
        | 'completedAt'
        | 'error'
        | 'errorCode'
        | 'canResend'
        | 'interruptedBackend'
        | 'interruptionTimeoutMs'
        | 'executorKind'
        | 'effectivePolicyHash'
        | 'capabilitySetHash'
        | 'policySnapshotVersion'
        | 'checkpointVersion'
        | 'waitingRequestId'
        | 'checkpointId'
        | 'stepCount'
        | 'effectCount'
        | 'closedCheckpoint'
        | 'closedTrace'
      >
    >,
  ): Promise<ConversationGenerationRunEntity | null>;
}
