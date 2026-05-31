import type { ImprovementSignalType } from '@/server/shared/enums/improvements/improvement-signal-type.enum';
import type { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';

export type ImprovementSignalInput = {
  type: ImprovementSignalType;
  scopeType: MemoryScopeType;
  scopeId?: UUID | null;
  content: string;
  source?: string | null;
  conversationId?: UUID | null;
  taskId?: UUID | null;
  stepId?: UUID | null;
  messageId?: UUID | null;
  metadata?: Record<string, unknown> | null;
};

export abstract class ImprovementSignalContract {
  abstract create(input: ImprovementSignalInput): Promise<void>;
}
