import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';

export type TaskImprovementSignalInput = {
  scopeType: MemoryScopeType;
  scopeId: UUID | null;
  content: string;
  source: string;
  taskId: UUID;
  stepId: UUID;
  metadata: Record<string, unknown>;
};

export abstract class TaskImprovementSignalContract {
  abstract createStepValidationSignal(input: TaskImprovementSignalInput): Promise<unknown>;
}
