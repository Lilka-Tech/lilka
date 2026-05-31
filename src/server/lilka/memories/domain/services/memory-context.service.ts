import { Injectable } from '@nestjs/common';
import { ExecuteMcpToolUseCase } from '@/server/lilka/mcps/domain/use-cases/execute-mcp-tool.use-case';
import { formatExternalMcpSearchSection } from '@/server/lilka/memory-strategies/domain/helpers/external-mcp-search.helper';
import { MemoryStrategyRepository } from '@/server/lilka/memory-strategies/domain/repositories/memory-strategy.repository';
import { MemoryStrategyPolicyService } from '@/server/lilka/memory-strategies/domain/services/memory-strategy-policy.service';
import type { ExternalMcpStrategyConfig } from '@/server/lilka/memory-strategies/domain/types/external-mcp-strategy-config.type';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { MemoryStrategyKind } from '@/server/shared/enums/memories/memory-strategy-kind.enum';
import type { MemoryEntryEntity } from '../entities/memory-entry.entity';
import { MemoryRepository, type MemoryScope } from '../repositories/memory.repository';

export type BuildMemoryContextInput = {
  userProfileId?: string | null;
  projectId?: string | null;
  agencyId?: string | null;
  agentId?: string | null;
  skillId?: string | null;
  conversationId?: string | null;
  query?: string;
};

@Injectable()
export class MemoryContextService {
  constructor(
    private readonly repository: MemoryRepository,
    private readonly memoryStrategyRepository: MemoryStrategyRepository,
    private readonly memoryStrategyPolicy: MemoryStrategyPolicyService,
    private readonly executeMcpTool: ExecuteMcpToolUseCase,
  ) {}

  async build(input: BuildMemoryContextInput): Promise<string> {
    const strategies = await this.memoryStrategyRepository.findAll();
    const enabledKinds = new Set(strategies.filter((strategy) => strategy.enabled).map((strategy) => strategy.kind));
    const scopes = this.toScopes(input);
    const sections: string[] = [];

    for (const scope of scopes) {
      const setting = await this.repository.findScopeSetting(scope);
      if (setting && !setting.enabled) continue;
      if (!this.memoryStrategyPolicy.isScopeStrategyActive(setting?.memoryStrategy ?? null, enabledKinds)) continue;

      const entries = this.filterEntries(
        await this.repository.queryMemories({
          ...scope,
          active: true,
          query: input.query,
          take: setting?.maxContextEntries ?? 12,
        }),
        enabledKinds,
      );
      if (entries.length === 0) continue;
      sections.push(
        [`Scope: ${scope.scopeType}${scope.scopeId ? `/${scope.scopeId}` : ''}`, ...entries.map((entry) => `- ${entry.title}: ${entry.content}`)].join('\n'),
      );
    }

    const externalSection = await this.buildExternalMcpSection(strategies, enabledKinds, input.query);
    if (externalSection) sections.push(externalSection);

    if (sections.length === 0) return '';
    return ['Memórias relevantes:', ...sections].join('\n\n');
  }

  private async buildExternalMcpSection(
    strategies: Awaited<ReturnType<MemoryStrategyRepository['findAll']>>,
    enabledKinds: Set<MemoryStrategyKind>,
    query?: string,
  ): Promise<string | null> {
    if (!query?.trim() || !enabledKinds.has(MemoryStrategyKind.EXTERNAL_MCP)) return null;

    const externalStrategy = this.memoryStrategyPolicy.findExternalMcpStrategy(strategies);
    if (!externalStrategy) return null;

    const config = externalStrategy.config as ExternalMcpStrategyConfig;
    const searchToolName = config.searchToolName;
    if (!searchToolName) return null;

    const rawResult = await this.executeMcpTool.execute(searchToolName, {
      query: query.trim().slice(0, 250),
      limit: config.searchLimit ?? 5,
    });

    return formatExternalMcpSearchSection(config.mcpName ?? 'MemPalace', rawResult);
  }

  private toScopes(input: BuildMemoryContextInput): MemoryScope[] {
    const scopes: Array<MemoryScope | null> = [
      { scopeType: MemoryScopeType.USER, scopeId: input.userProfileId ?? null },
      input.projectId ? { scopeType: MemoryScopeType.PROJECT, scopeId: input.projectId } : null,
      input.agencyId ? { scopeType: MemoryScopeType.AGENCY, scopeId: input.agencyId } : null,
      input.agentId ? { scopeType: MemoryScopeType.AGENT, scopeId: input.agentId } : null,
      input.skillId ? { scopeType: MemoryScopeType.SKILL, scopeId: input.skillId } : null,
      input.conversationId ? { scopeType: MemoryScopeType.CONVERSATION, scopeId: input.conversationId } : null,
    ];
    return scopes.filter((scope): scope is MemoryScope => Boolean(scope));
  }

  private filterEntries(entries: MemoryEntryEntity[], enabledKinds: Set<MemoryStrategyKind>): MemoryEntryEntity[] {
    return entries.filter((entry) => {
      const kind = entry.memoryStrategy?.kind;
      if (!kind) return true;
      if (!this.memoryStrategyPolicy.isKindEnabled(kind, enabledKinds)) return false;
      if (kind === MemoryStrategyKind.EXTERNAL_MCP) {
        return this.memoryStrategyPolicy.hasExternalMcpConfig(entry.memoryStrategy?.config as ExternalMcpStrategyConfig | null | undefined);
      }
      return true;
    });
  }
}
