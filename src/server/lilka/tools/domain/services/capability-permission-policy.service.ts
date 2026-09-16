import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { ToolRegistryContract } from '../contracts/tool-registry.contract';
import { ToolRepository } from '../repositories/tool.repository';
import { isToolPermissionSelectable } from './capability-permission-policy.helpers';

export { isToolPermissionSelectable, NON_SELECTABLE_TOOL_NAMES } from './capability-permission-policy.helpers';

type PermissionInput = { kind?: ToolCallPermissionKind; toolId?: string | null; skillId?: string | null };

@Injectable()
export class CapabilityPermissionPolicyService {
  constructor(
    private readonly tools: ToolRepository,
    private readonly registry: ToolRegistryContract,
    @Optional() private readonly customToolRuntime?: CustomToolRuntimeService,
    @Optional() private readonly dataSource?: DataSource,
  ) {}

  async assertSelectable(permissions: PermissionInput[] | undefined, projectId?: string | null): Promise<void> {
    const toolIds = [...new Set((permissions ?? []).flatMap((p) => (p.kind === ToolCallPermissionKind.TOOL && p.toolId ? [p.toolId] : [])))];
    for (const id of toolIds) {
      const entity = await this.tools.findById(id);
      if (!entity) throw new BadRequestException(`Unknown tool permission: ${id}`);
      if (entity.kind === 'custom') {
        if (!entity.projectId || !entity.executor || !entity.runtimeName) throw new BadRequestException(`Custom tool "${entity.name}" is incomplete`);
        if (!projectId || entity.projectId !== projectId) throw new BadRequestException(`Custom tool "${entity.name}" belongs to another project`);
        if (entity.status !== 'ready') {
          throw new BadRequestException(`Custom tool "${entity.name}" is not ready for association (${entity.status})`);
        }
        const readiness = await this.customToolRuntime?.readiness(entity, projectId);
        if (readiness && !readiness.available) throw new BadRequestException(readiness.reason);
        continue;
      }
      const definition = this.registry.get(entity.name);
      if (!isToolPermissionSelectable(true, definition)) {
        throw new BadRequestException(`Tool "${entity.name}" is automatic and cannot be selected as a permission`);
      }
    }
    const skillIds = [...new Set((permissions ?? []).flatMap((p) => (p.kind === ToolCallPermissionKind.SKILL && p.skillId ? [p.skillId] : [])))];
    for (const id of skillIds) {
      const skill = await this.dataSource?.getRepository(SkillEntity).findOneBy({ id: id as never });
      if (!skill) throw new BadRequestException(`Unknown skill permission: ${id}`);
      if (skill.originProjectId && skill.originProjectId !== projectId) {
        throw new BadRequestException(`Skill "${skill.name}" belongs to another project; clone it into this project first`);
      }
    }
  }
}
