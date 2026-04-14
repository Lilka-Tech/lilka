import { Injectable } from '@nestjs/common';
import type { ToolEntity } from '../../domain/entities/tool.entity';
import type { ToolGroupEntity } from '../../domain/entities/tool-group.entity';

@Injectable()
export class ToolFormatter {
  toDto(entity: ToolEntity) {
    return {
      id: entity.id,
      name: entity.name,
      description: entity.description,
      source: entity.source,
      parametersSchema: entity.parametersSchema ?? null,
      groupId: entity.groupId ?? null,
      group: entity.group
        ? {
            id: entity.group.id,
            name: entity.group.name,
            slug: entity.group.slug,
            icon: entity.group.icon ?? null,
          }
        : null,
    };
  }

  toDtoList(entities: ToolEntity[]) {
    return entities.map((entity) => this.toDto(entity));
  }

  toGroupDto(entity: ToolGroupEntity) {
    return {
      id: entity.id,
      name: entity.name,
      slug: entity.slug,
      description: entity.description,
      icon: entity.icon ?? null,
      tools: (entity.tools ?? []).map((tool) => this.toDto(tool)),
    };
  }

  toGroupDtoList(entities: ToolGroupEntity[]) {
    return entities.map((entity) => this.toGroupDto(entity));
  }
}
