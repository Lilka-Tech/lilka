import { Injectable } from '@nestjs/common';
import type { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import type { CommandSnapshot } from '../../domain/dtos/messages.dto';

@Injectable()
export class CommandSnapshotMapper {
  toSnapshot(entity: CommandEntity): CommandSnapshot {
    return {
      id: entity.id,
      name: entity.name,
      description: entity.description,
      inputTemplate: entity.inputTemplate ?? null,
      agentId: entity.agent?.id ?? null,
    };
  }
}
