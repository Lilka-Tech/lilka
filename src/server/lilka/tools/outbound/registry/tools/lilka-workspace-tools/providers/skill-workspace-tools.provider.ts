import { Injectable } from '@nestjs/common';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { SkillGroupService } from '@/server/lilka/skills/domain/services/skill-group.service';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { DeleteSkillWithFileUseCase } from '@/server/lilka/skills/domain/use-cases/delete-skill-with-file.use-case';
import { ExecuteSkillCatalogScriptUseCase } from '@/server/lilka/skills/domain/use-cases/execute-skill-catalog-script.use-case';
import { QuerySkillByIdUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-id.use-case';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
import { ReadSkillCatalogFileUseCase } from '@/server/lilka/skills/domain/use-cases/read-skill-catalog-file.use-case';
import { SearchSkillCatalogUseCase } from '@/server/lilka/skills/domain/use-cases/search-skill-catalog.use-case';
import { UpdateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill.use-case';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

type SearchSkillsToolInput = {
  query?: string;
  sources?: Array<'installed' | 'lilka-marketplace' | 'skills-sh' | 'huggingface' | 'skillregistry'>;
  limit?: number;
};

@Injectable()
export class SkillWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly querySkillsUseCase: QuerySkillsUseCase,
    private readonly querySkillByIdUseCase: QuerySkillByIdUseCase,
    private readonly createSkillUseCase: CreateSkillUseCase,
    private readonly updateSkillUseCase: UpdateSkillUseCase,
    private readonly deleteSkillWithFileUseCase: DeleteSkillWithFileUseCase,
    private readonly searchSkillCatalogUseCase: SearchSkillCatalogUseCase,
    private readonly readSkillCatalogFileUseCase: ReadSkillCatalogFileUseCase,
    private readonly executeSkillCatalogScriptUseCase: ExecuteSkillCatalogScriptUseCase,
    private readonly skillGroupService: SkillGroupService,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_skills', async () => {
      const [skills, error] = await this.querySkillsUseCase.execute();
      if (error) throw error;
      return (skills ?? []).map((skill) => this.workspaceMappers.mapSkillSummary(skill));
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

    this.register('create_skill', async ({ name, description, groupId }: { name: string; description: string; groupId?: string }) => {
      const [skill, error] = await this.createSkillUseCase.execute({ name, description, groupId });
      if (error) throw error;
      return WorkspaceToolResultHelper.build('skill', 'created', {
        id: skill?.id,
        name: skill?.name,
      });
    });

    this.register('update_skill', async ({ id, name, description, groupId }: { id: string; name?: string; description?: string; groupId?: string }) => {
      const [skill, error] = await this.updateSkillUseCase.execute({ id, name, description, groupId });
      if (error) throw error;
      return WorkspaceToolResultHelper.build('skill', 'updated', {
        id: skill?.id,
        name: skill?.name,
      });
    });

    this.register('delete_skill', async ({ id }: { id: string }) => {
      const [skill, queryError] = await this.querySkillByIdUseCase.execute(id);
      if (queryError) throw queryError;
      await this.deleteSkillWithFileUseCase.execute(id);
      return WorkspaceToolResultHelper.build('skill', 'deleted', {
        id,
        name: skill?.name ?? undefined,
      });
    });

    this.register('search_skills', async (input: SearchSkillsToolInput & Record<string, unknown>) => {
      const includeFiles = typeof input.include_files === 'boolean' ? input.include_files : false;
      return this.searchSkillCatalogUseCase.execute({
        query: input.query ?? '',
        sources: input.sources,
        limit: input.limit ?? 20,
        // biome-ignore lint/style/useNamingConvention: external catalog/tool contract uses snake_case.
        include_files: includeFiles,
      });
    });

    this.register('read_skill', async (input: { ref: string; path?: string }) => this.readSkillCatalogFileUseCase.execute(input));

    this.register('execute_skill_script', async (input: { ref: string; scriptName: string; args?: Record<string, string> }) =>
      this.executeSkillCatalogScriptUseCase.execute({
        ref: input.ref,
        scriptName: input.scriptName,
        args: input.args ?? {},
      }),
    );
  }
}
