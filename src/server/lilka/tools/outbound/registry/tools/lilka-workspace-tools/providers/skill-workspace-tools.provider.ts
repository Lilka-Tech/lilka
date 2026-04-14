import { Injectable } from '@nestjs/common';
import { ToolRegistry } from '@server/lilka/tools/outbound/ports/tool.registry';
import { SkillService } from '@/server/lilka/skills/domain/services/skill.service';
import { SkillGroupService } from '@/server/lilka/skills/domain/services/skill-group.service';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class SkillWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly skillService: SkillService,
    private readonly skillGroupService: SkillGroupService,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    private readonly resultHelper: WorkspaceToolResultHelper,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_skills', async () => {
      const skills = await this.skillService.findAll();
      return skills.map((skill) => this.workspaceMappers.mapSkillSummary(skill));
    });

    this.register('list_skill_groups', async () => {
      const groups = await this.skillGroupService.findAll();
      return groups.map((g) => ({
        id: g.id,
        name: g.name,
        description: g.description,
        icon: g.icon,
      }));
    });

    this.register(
      'create_skill',
      async ({
        name,
        description,
        groupId,
      }: {
        name: string;
        description: string;
        groupId?: string;
      }) => {
        const skill = await this.skillService.create({ name, description, groupId });
        return this.resultHelper.build('skill', 'created', {
          id: skill?.id,
          name: skill?.name,
        });
      },
    );

    this.register(
      'update_skill',
      async ({
        id,
        name,
        description,
        groupId,
      }: {
        id: string;
        name?: string;
        description?: string;
        groupId?: string;
      }) => {
        const skill = await this.skillService.update({ id, name, description, groupId });
        return this.resultHelper.build('skill', 'updated', {
          id: skill?.id,
          name: skill?.name,
        });
      },
    );

    this.register('delete_skill', async ({ id }: { id: string }) => {
      const skill = await this.skillService.findById(id);
      await this.skillService.deleteWithFile(id);
      return this.resultHelper.build('skill', 'deleted', {
        id,
        name: skill?.name,
      });
    });
  }
}
