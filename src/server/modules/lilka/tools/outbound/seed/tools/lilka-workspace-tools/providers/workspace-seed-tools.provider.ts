import { Injectable } from '@nestjs/common';
import { ToolService } from '@/server/modules/lilka/tools/domain/services/tool.service';
import { ToolGroupService } from '@/server/modules/lilka/tools/domain/services/tool-group.service';
import { WorkspaceToolSchemas } from '../workspace.tools';

@Injectable()
export class WorkspaceSeedTools {
  constructor(
    private readonly toolService: ToolService,
    private readonly toolGroupService: ToolGroupService,
  ) {}

  async seedWorkspaceToolGroups(): Promise<void> {
    const group = await this.toolGroupService.findBySlug('workspace');
    if (!group) return;

    for (const [toolName, schema] of Object.entries(WorkspaceToolSchemas)) {
      const existing = await this.toolService.queryTools({ name: toolName });
      if (existing.length === 0) {
        await this.toolService.createTool({
          name: toolName,
          description: schema.description,
          parametersSchema: schema.parametersSchema,
          source: 'internal',
          groupId: group.id,
        });
      } else if (!existing[0].groupId) {
        await this.toolService.updateTool(existing[0].id, { groupId: group.id });
      }
    }
  }
}
