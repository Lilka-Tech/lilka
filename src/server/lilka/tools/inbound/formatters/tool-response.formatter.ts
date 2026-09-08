import type { ToolEntity } from '../../domain/entities/tool.entity';
import type { ToolGroupEntity } from '../../domain/entities/tool-group.entity';
import type { ToolGroupWithTools } from '../../domain/repositories/tool.repository';
import type { ToolGroupResponse, ToolResponse } from '../dtos/tool.dto';

export function toToolResponse(entity: ToolEntity): ToolResponse {
  return {
    id: entity.id,
    name: entity.displayName ?? entity.name,
    description: entity.description,
    source: entity.source,
    parametersSchema: entity.parametersSchema ?? null,
    version: entity.version ?? null,
    kind: entity.kind,
    projectId: entity.projectId ?? null,
    ref: entity.ref ?? null,
    runtimeName: entity.runtimeName ?? null,
    executorType: entity.executor?.type ?? null,
    executor: entity.executor ?? null,
    outputSchema: entity.outputSchema ?? null,
    status: entity.status,
    digest: entity.digest ?? null,
    permissionManifest: entity.permissionManifest ?? null,
    compatibility: entity.compatibility ?? null,
    origin: entity.origin ?? null,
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

export function toToolListResponse(entities: ToolEntity[]): ToolResponse[] {
  return entities.map((entity) => toToolResponse(entity));
}

export function toToolGroupResponse(entity: ToolGroupEntity | ToolGroupWithTools): ToolGroupResponse {
  const tools = 'tools' in entity ? entity.tools : [];
  return {
    id: entity.id,
    name: entity.name,
    slug: entity.slug,
    description: entity.description,
    icon: entity.icon ?? null,
    tools: (tools ?? []).map((tool) => toToolResponse(tool)),
  };
}

export function toToolGroupListResponse(entities: Array<ToolGroupEntity | ToolGroupWithTools>): ToolGroupResponse[] {
  return entities.map((entity) => toToolGroupResponse(entity));
}
