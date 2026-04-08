import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { ToolService } from '@/server/modules/lilka/tools/domain/services/tool.service';
import { ToolGroupService } from '@/server/modules/lilka/tools/domain/services/tool-group.service';
import { ToolRegistry } from '@/server/modules/lilka/tools/outbound/ports/tool.registry';
import { ToolGroupsSeed } from './tool-groups.seed';

@Injectable()
export class ToolsSeed implements OnApplicationBootstrap {
  constructor(
    private readonly toolService: ToolService,
    private readonly toolGroupService: ToolGroupService,
    private readonly toolRegistry: ToolRegistry,
    private readonly toolGroupsSeed: ToolGroupsSeed,
  ) {}

  async onApplicationBootstrap() {
    await this.toolGroupsSeed.seedGroups();
    await this.seedTools();
  }

  private async seedTools(): Promise<void> {
    const groupCache = new Map<string, string>();

    for (const tool of this.toolRegistry.values()) {
      const groupId = await this.resolveGroupId(tool.group, groupCache);
      const existing = await this.toolService.queryTools({ name: tool.name });

      if (existing.length === 0) {
        await this.toolService.createTool({
          name: tool.name,
          description: tool.description,
          parametersSchema: tool.parametersSchema,
          source: 'internal',
          groupId,
        });
      } else if (!existing[0].groupId && groupId) {
        await this.toolService.updateTool(existing[0].id, { groupId });
      }
    }
  }

  private async resolveGroupId(slug: string, cache: Map<string, string>): Promise<string | null> {
    if (!slug) return null;
    if (cache.has(slug)) return cache.get(slug)!;
    const group = await this.toolGroupService.findBySlug(slug);
    if (group) cache.set(slug, group.id);
    return group?.id ?? null;
  }
}
