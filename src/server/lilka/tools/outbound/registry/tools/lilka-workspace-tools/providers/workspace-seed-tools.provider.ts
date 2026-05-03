import { Injectable } from '@nestjs/common';
import { CreateToolUseCase } from '@/server/lilka/tools/domain/use-cases/create-tool.use-case';
import { FindToolGroupBySlugUseCase } from '@/server/lilka/tools/domain/use-cases/find-tool-group-by-slug.use-case';
import { QueryToolsUseCase } from '@/server/lilka/tools/domain/use-cases/query-tools.use-case';
import { UpdateToolUseCase } from '@/server/lilka/tools/domain/use-cases/update-tool.use-case';
import { WorkspaceToolSchemas } from '../workspace.config';

@Injectable()
export class WorkspaceSeedTools {
  constructor(
    private readonly queryToolsUseCase: QueryToolsUseCase,
    private readonly createToolUseCase: CreateToolUseCase,
    private readonly updateToolUseCase: UpdateToolUseCase,
    private readonly findToolGroupBySlugUseCase: FindToolGroupBySlugUseCase,
  ) {}

  async seedWorkspaceToolGroups(): Promise<void> {
    const groupCache = new Map<string, string>();

    for (const [toolName, schema] of Object.entries(WorkspaceToolSchemas)) {
      const groupId = await this.resolveGroupId(schema.group, groupCache);
      if (!groupId) continue;

      const existing = await this.queryToolsUseCase.execute({ name: toolName });
      if (existing.length === 0) {
        await this.createToolUseCase.execute({
          name: toolName,
          description: schema.description,
          parametersSchema: schema.parametersSchema,
          source: 'internal',
          groupId,
        });
      } else if (existing[0].groupId !== groupId) {
        await this.updateToolUseCase.execute(existing[0].id, { groupId });
      }
    }
  }

  private async resolveGroupId(slug: string, cache: Map<string, string>): Promise<string | null> {
    const cached = cache.get(slug);
    if (cached) return cached;
    const group = await this.findToolGroupBySlugUseCase.execute(slug);
    if (!group) return null;
    cache.set(slug, group.id);
    return group.id;
  }
}
