import { Injectable } from '@nestjs/common';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import type { TaskSnapshot } from '../../domain/types/task-snapshot.type';

@Injectable()
export class TaskSnapshotMapper {
  toSnapshot(entity: TaskEntity): TaskSnapshot {
    return {
      id: entity.id,
      commandId: entity.commandId ?? null,
    };
  }
}
