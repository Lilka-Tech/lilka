import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool-groups.const';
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
    const group = await this.findToolGroupBySlugUseCase.execute(WORKSPACE_TOOL_GROUP);
    if (!group) return;

    for (const [toolName, schema] of Object.entries(WorkspaceToolSchemas)) {
      const existing = await this.queryToolsUseCase.execute({ name: toolName });
      if (existing.length === 0) {
        await this.createToolUseCase.execute({
          name: toolName,
          description: schema.description,
          parametersSchema: schema.parametersSchema,
          source: 'internal',
          groupId: group.id,
        });
      } else if (!existing[0].groupId) {
        await this.updateToolUseCase.execute(existing[0].id, { groupId: group.id });
      }
    }
  }
}
