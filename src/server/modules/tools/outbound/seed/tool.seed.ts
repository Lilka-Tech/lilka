import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { ToolService } from '@/server/modules/tools/domain/services/tool.service';
import { ToolRegistry } from '@/server/modules/tools/outbound/ports/tool.registry';

@Injectable()
export class ToolsSeed implements OnApplicationBootstrap {
  constructor(
    private readonly toolService: ToolService,
    private readonly toolRegistry: ToolRegistry,
  ) {}

  onApplicationBootstrap() {
    this.seedTools();
  }

  async seedTools(): Promise<void> {
    for (const tool of this.toolRegistry.values()) {
      const existing = await this.toolService.queryTools({ name: tool.name });

      if (existing.length === 0) {
        await this.toolService.createTool({
          name: tool.name,
          description: tool.description,
          parametersSchema: tool.parametersSchema,
          source: 'internal',
        });
      }
    }
  }
}
