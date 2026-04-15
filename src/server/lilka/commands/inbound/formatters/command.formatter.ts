import { Injectable } from '@nestjs/common';
import type { CommandEntity } from '../../domain/entities/command.entity';

@Injectable()
export class CommandFormatter {
  toCommandResponse(entity: CommandEntity) {
    return {
      id: entity.id,
      name: entity.name,
      description: entity.description,
      inputTemplate: entity.inputTemplate ?? null,
      agentId: entity.agent?.id ?? null,
    };
  }

  toCommandListResponse(entities: CommandEntity[]) {
    return entities.map((entity) => this.toCommandResponse(entity));
  }
}
