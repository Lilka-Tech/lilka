import { BadRequestException, Injectable } from '@nestjs/common';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { ToolRegistryContract } from '../contracts/tool-registry.contract';
import { ToolRepository } from '../repositories/tool.repository';
import { isToolPermissionSelectable } from './capability-permission-policy.helpers';

export { isToolPermissionSelectable, NON_SELECTABLE_TOOL_NAMES } from './capability-permission-policy.helpers';

type PermissionInput = { kind?: ToolCallPermissionKind; toolId?: string | null };

@Injectable()
export class CapabilityPermissionPolicyService {
  constructor(
    private readonly tools: ToolRepository,
    private readonly registry: ToolRegistryContract,
  ) {}

  async assertSelectable(permissions: PermissionInput[] | undefined, projectId?: string | null): Promise<void> {
    const toolIds = [...new Set((permissions ?? []).flatMap((p) => (p.kind === ToolCallPermissionKind.TOOL && p.toolId ? [p.toolId] : [])))];
    for (const id of toolIds) {
      const entity = await this.tools.findById(id);
      if (!entity) throw new BadRequestException(`Unknown tool permission: ${id}`);
      if (entity.kind === 'custom') {
        if (!entity.projectId || !entity.executor || !entity.runtimeName) throw new BadRequestException(`Custom tool "${entity.name}" is incomplete`);
        if (!projectId || entity.projectId !== projectId) throw new BadRequestException(`Custom tool "${entity.name}" belongs to another project`);
        continue;
      }
      const definition = this.registry.get(entity.name);
      if (!isToolPermissionSelectable(true, definition)) {
        throw new BadRequestException(`Tool "${entity.name}" is automatic and cannot be selected as a permission`);
      }
    }
  }
}
