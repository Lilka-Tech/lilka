import { BadRequestException, Injectable } from '@nestjs/common';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { ToolRegistryContract } from '../contracts/tool-registry.contract';
import { ToolRepository } from '../repositories/tool.repository';
import type { ToolDefinition } from '../types/tool.types';

export const NON_SELECTABLE_TOOL_NAMES = new Set([
  'search_tools',
  'execute_tool',
  'find_mcp',
  'execute_mcp',
  'search_skills',
  'read_skill',
  'execute_skill_script',
  'check_process',
  'await_process',
]);

export function isToolPermissionSelectable(entityExists: boolean, definition: ToolDefinition | undefined): boolean {
  return entityExists && Boolean(definition) && definition?.dbSource !== 'instruction' && !NON_SELECTABLE_TOOL_NAMES.has(definition?.name ?? '');
}

type PermissionInput = { kind?: ToolCallPermissionKind; toolId?: string | null };

@Injectable()
export class CapabilityPermissionPolicyService {
  constructor(
    private readonly tools: ToolRepository,
    private readonly registry: ToolRegistryContract,
  ) {}

  async assertSelectable(permissions: PermissionInput[] | undefined): Promise<void> {
    const toolIds = [...new Set((permissions ?? []).flatMap((p) => (p.kind === ToolCallPermissionKind.TOOL && p.toolId ? [p.toolId] : [])))];
    for (const id of toolIds) {
      const entity = await this.tools.findById(id);
      if (!entity) throw new BadRequestException(`Unknown tool permission: ${id}`);
      const definition = this.registry.get(entity.name);
      if (!isToolPermissionSelectable(true, definition)) {
        throw new BadRequestException(`Tool "${entity.name}" is automatic and cannot be selected as a permission`);
      }
    }
  }
}
