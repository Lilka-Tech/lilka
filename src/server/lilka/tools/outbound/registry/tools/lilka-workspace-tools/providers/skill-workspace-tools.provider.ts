import { Injectable } from '@nestjs/common';
import { ToolRegistry } from '@server/lilka/tools/outbound/ports/tool.registry';
import { SkillGroupService } from '@/server/lilka/skills/domain/services/skill-group.service';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { DeleteSkillWithFileUseCase } from '@/server/lilka/skills/domain/use-cases/delete-skill-with-file.use-case';
import { QuerySkillByIdUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-id.use-case';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
import { UpdateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill.use-case';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class SkillWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly querySkillsUseCase: QuerySkillsUseCase,
    private readonly querySkillByIdUseCase: QuerySkillByIdUseCase,
    private readonly createSkillUseCase: CreateSkillUseCase,
    private readonly updateSkillUseCase: UpdateSkillUseCase,
    private readonly deleteSkillWithFileUseCase: DeleteSkillWithFileUseCase,
    private readonly skillGroupService: SkillGroupService,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    private readonly resultHelper: WorkspaceToolResultHelper,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_skills', async () => {
      const skills = await this.querySkillsUseCase.execute();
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
        const skill = await this.createSkillUseCase.execute({ name, description, groupId });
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
        const skill = await this.updateSkillUseCase.execute({ id, name, description, groupId });
        return this.resultHelper.build('skill', 'updated', {
          id: skill?.id,
          name: skill?.name,
        });
      },
    );

    this.register('delete_skill', async ({ id }: { id: string }) => {
      const skill = await this.querySkillByIdUseCase.execute(id);
      await this.deleteSkillWithFileUseCase.execute(id);
      return this.resultHelper.build('skill', 'deleted', {
        id,
        name: skill?.name,
      });
    });
  }
}
