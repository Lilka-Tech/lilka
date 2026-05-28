import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { MCP_TOOL_GROUP } from '../../domain/types/tool.types';
import { CreateToolUseCase } from '../../domain/use-cases/create-tool.use-case';
import { DeleteToolUseCase } from '../../domain/use-cases/delete-tool.use-case';
import { FindToolGroupBySlugUseCase } from '../../domain/use-cases/find-tool-group-by-slug.use-case';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';
import { UpdateToolUseCase } from '../../domain/use-cases/update-tool.use-case';
import { ToolRegistryAdapter as ToolRegistry } from '../../outbound/adapters/tool-registry.adapter';
import { ToolGroupsSeed } from './tool-groups.seed';

const PROGRESSIVE_INSTRUCTION_TOOLS = [
  {
    name: 'progressive_tool_instructions',
    description: [
      'Ferramentas em modo progressive:',
      '- Use search_tools para descobrir ferramentas operacionais disponíveis e seus schemas.',
      '- Use execute_tool para executar uma ferramenta operacional descoberta.',
      '- Use find_mcp para descobrir ferramentas MCP disponíveis e execute_mcp para executá-las.',
    ].join('\n'),
  },
  {
    name: 'progressive_skill_instructions',
    description: [
      'Skills em modo progressive:',
      '- Use search_tools para descobrir search_skills, read_skill e execute_skill_script quando precisar de skills.',
      '- Use execute_tool para chamar search_skills, read_skill e execute_skill_script.',
      '- read_skill lê SKILL.md por padrão quando path não é informado.',
      '- execute_skill_script só executa scripts declarados no manifest.json da skill.',
    ].join('\n'),
  },
] as const;

@Injectable()
export class ToolsSeed implements OnApplicationBootstrap {
  constructor(
    private readonly queryToolsUseCase: QueryToolsUseCase,
    private readonly createToolUseCase: CreateToolUseCase,
    private readonly updateToolUseCase: UpdateToolUseCase,
    private readonly deleteToolUseCase: DeleteToolUseCase,
    private readonly findToolGroupBySlugUseCase: FindToolGroupBySlugUseCase,
    private readonly toolRegistry: ToolRegistry,
    private readonly toolGroupsSeed: ToolGroupsSeed,
  ) {}

  async onApplicationBootstrap() {
    await this.toolGroupsSeed.seedGroups();
    await this.seedTools();
  }

  private async seedTools(): Promise<void> {
    const groupCache = new Map<string, string>();
    await this.seedProgressiveInstructionTools(groupCache);

    for (const tool of this.toolRegistry.values()) {
      if (tool.group === MCP_TOOL_GROUP) {
        await this.removePersistedMcpTool(tool.name);
        continue;
      }

      const groupId = await this.resolveGroupId(tool.group, groupCache);
      const existing = await this.queryToolsUseCase.execute({ name: tool.name });

      if (existing.length === 0) {
        await this.createToolUseCase.execute({
          name: tool.name,
          description: tool.description,
          parametersSchema: tool.parametersSchema,
          source: 'internal',
          groupId,
        });
      } else if (!existing[0].groupId && groupId) {
        await this.updateToolUseCase.execute(existing[0].id, { groupId });
      }
    }
  }

  private async seedProgressiveInstructionTools(groupCache: Map<string, string>): Promise<void> {
    const groupId = await this.resolveGroupId('ai', groupCache);
    for (const tool of PROGRESSIVE_INSTRUCTION_TOOLS) {
      const existing = await this.queryToolsUseCase.execute({ name: tool.name });
      if (existing.length === 0) {
        await this.createToolUseCase.execute({
          name: tool.name,
          description: tool.description,
          parametersSchema: { type: 'object', properties: {}, additionalProperties: false },
          source: 'instruction',
          groupId,
        });
        continue;
      }
      if (existing[0].description !== tool.description || existing[0].source !== 'instruction' || existing[0].groupId !== groupId) {
        await this.updateToolUseCase.execute(existing[0].id, { description: tool.description, source: 'instruction', groupId });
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

  private async removePersistedMcpTool(name: string): Promise<void> {
    const existing = await this.queryToolsUseCase.execute({ name });
    await Promise.all(existing.map((tool) => this.deleteToolUseCase.execute(tool.id)));
  }
}
