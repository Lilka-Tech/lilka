import { Injectable } from '@nestjs/common';
import type { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import type { CommandSnapshot } from '../../domain/types/command-snapshot.type';

@Injectable()
export class CommandSnapshotMapper {
  toSnapshot(entity: CommandEntity): CommandSnapshot {
    return {
      id: entity.id,
      inputTemplate: entity.inputTemplate ?? null,
    };
  }
}
