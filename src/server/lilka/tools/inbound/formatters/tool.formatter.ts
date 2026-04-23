import { Injectable } from '@nestjs/common';
import type { ToolEntity } from '../../domain/entities/tool.entity';
import type { ToolGroupEntity } from '../../domain/entities/tool-group.entity';
import type { ToolGroupWithTools } from '../../domain/repositories/tool.repository';

@Injectable()
export class ToolFormatter {
  toToolResponse(entity: ToolEntity) {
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

  toToolListResponse(entities: ToolEntity[]) {
    return entities.map((entity) => this.toToolResponse(entity));
  }

  toToolGroupResponse(entity: ToolGroupEntity | ToolGroupWithTools) {
    const tools = 'tools' in entity ? entity.tools : [];
    return {
      id: entity.id,
      name: entity.name,
      slug: entity.slug,
      description: entity.description,
      icon: entity.icon ?? null,
      tools: (tools ?? []).map((tool) => this.toToolResponse(tool)),
    };
  }

  toToolGroupListResponse(entities: Array<ToolGroupEntity | ToolGroupWithTools>) {
    return entities.map((entity) => this.toToolGroupResponse(entity));
  }
}
