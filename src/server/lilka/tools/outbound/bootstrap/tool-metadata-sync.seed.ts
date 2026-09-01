import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { MCP_TOOL_GROUP } from '../../domain/types/tool.types';
import { CreateToolUseCase } from '../../domain/use-cases/create-tool.use-case';
import { DeleteToolUseCase } from '../../domain/use-cases/delete-tool.use-case';
import { FindToolGroupBySlugUseCase } from '../../domain/use-cases/find-tool-group-by-slug.use-case';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';
import { UpdateToolUseCase } from '../../domain/use-cases/update-tool.use-case';
import { ToolRegistryAdapter as ToolRegistry } from '../adapters/tool-registry.adapter';
import { isRuntimeCatalogTool } from '../tools/runtime';

const LEGACY_EMBEDDED_BROWSER_TOOL_NAMES = [
  'browser_navigate',
  'browser_click',
  'browser_type',
  'browser_scroll',
  'browser_screenshot',
  'browser_get_html',
  'browser_new_tab',
  'browser_close_tab',
  'browser_list_tabs',
  'browser_render_html',
] as const;

@Injectable()
export class ToolMetadataSyncSeed {
  constructor(
    private readonly queryToolsUseCase: QueryToolsUseCase,
    private readonly createToolUseCase: CreateToolUseCase,
    private readonly updateToolUseCase: UpdateToolUseCase,
    private readonly deleteToolUseCase: DeleteToolUseCase,
    private readonly findToolGroupBySlugUseCase: FindToolGroupBySlugUseCase,
    private readonly toolRegistry: ToolRegistry,
    @InjectPinoLogger(ToolMetadataSyncSeed.name)
    private readonly logger: PinoLogger,
  ) {}

  async sync(): Promise<void> {
    const groupCache = new Map<string, string>();

    await this.removePersistedTools(LEGACY_EMBEDDED_BROWSER_TOOL_NAMES);
    const persistedTools = await this.queryToolsUseCase.execute({});
    await Promise.all(
      persistedTools
        .filter((tool) => tool.name.startsWith('browse_'))
        .map((tool) => this.deleteToolUseCase.execute(tool.id)),
    );

    for (const tool of this.toolRegistry.values()) {
      if (tool.persist === false) {
        continue;
      }

      if (tool.group === MCP_TOOL_GROUP) {
        await this.removePersistedTool(tool.name);
        continue;
      }

      const groupId = await this.resolveGroupId(tool.group, groupCache);
      const existing = await this.queryToolsUseCase.execute({ name: tool.name });

      if (existing.length === 0) {
        await this.createToolUseCase.execute({
          name: tool.name,
          description: tool.description,
          parametersSchema: tool.parametersSchema,
          source: tool.dbSource ?? 'internal',
          groupId,
        });
      } else {
        const current = existing[0];
        const descriptionChanged = !current.descriptionEdited && current.description !== tool.description;
        const patch = {
          ...(descriptionChanged ? { description: tool.description } : {}),
          ...(JSON.stringify(current.parametersSchema ?? {}) !== JSON.stringify(tool.parametersSchema ?? {})
            ? { parametersSchema: tool.parametersSchema }
            : {}),
          ...(current.source !== (tool.dbSource ?? 'internal') ? { source: tool.dbSource ?? 'internal' } : {}),
          ...(current.groupId !== groupId ? { groupId } : {}),
        };

        if (Object.keys(patch).length > 0) {
          await this.updateToolUseCase.execute(current.id, patch);
        }

        if (current.descriptionEdited && current.description !== tool.description) {
          tool.originalDescription = tool.description;
          tool.description = current.description;
        }
      }
    }

    this.validateRegistry();
  }

  private validateRegistry(): void {
    for (const tool of this.toolRegistry.values()) {
      if (tool.persist === false) continue;
      if (!tool.group) {
        this.logger.warn(`Tool "${tool.name}" has no group`);
      }
      if (tool.execute && tool.executeIn) {
        this.logger.warn(`Tool "${tool.name}" has both execute and executeIn`);
      }
      if (isRuntimeCatalogTool(tool)) {
        if (tool.execute) {
          this.logger.warn(`Runtime catalog tool "${tool.name}" must not define execute`);
        }
        continue;
      }
      if (!tool.execute && !tool.executeIn && tool.dbSource !== 'instruction') {
        this.logger.warn(`Tool "${tool.name}" has no execute handler and no executeIn`);
      }
    }
  }

  private async resolveGroupId(slug: string, cache: Map<string, string>): Promise<string | null> {
    if (!slug) return null;
    const cached = cache.get(slug);
    if (cached) return cached;
    const group = await this.findToolGroupBySlugUseCase.execute(slug);
    if (group) cache.set(slug, group.id);
    return group?.id ?? null;
  }

  private async removePersistedTool(name: string): Promise<void> {
    const existing = await this.queryToolsUseCase.execute({ name });
    await Promise.all(existing.map((tool) => this.deleteToolUseCase.execute(tool.id)));
  }

  private async removePersistedTools(names: readonly string[]): Promise<void> {
    await Promise.all(names.map((name) => this.removePersistedTool(name)));
  }
}
