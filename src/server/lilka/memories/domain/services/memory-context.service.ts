import { Injectable } from '@nestjs/common';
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
  constructor(private readonly repository: MemoryRepository) {}

  async build(input: BuildMemoryContextInput): Promise<string> {
    const scopes = this.toScopes(input);
    const sections: string[] = [];

    for (const scope of scopes) {
      const setting = await this.repository.findScopeSetting(scope);
      if (setting && !setting.enabled) continue;
      if (setting?.memoryStrategy?.kind === MemoryStrategyKind.EXTERNAL_MCP && !this.hasExternalMcpConfig(setting.memoryStrategy.config)) continue;
      const entries = this.filterConfiguredEntries(
        await this.repository.queryMemories({
          ...scope,
          active: true,
          query: input.query,
          take: setting?.maxContextEntries ?? 12,
        }),
      );
      if (entries.length === 0) continue;
      sections.push(
        [`Scope: ${scope.scopeType}${scope.scopeId ? `/${scope.scopeId}` : ''}`, ...entries.map((entry) => `- ${entry.title}: ${entry.content}`)].join('\n'),
      );
    }

    if (sections.length === 0) return '';
    return ['Memórias relevantes:', ...sections].join('\n\n');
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

  private hasExternalMcpConfig(config?: Record<string, unknown> | null): boolean {
    return Boolean(config?.mcpId && (config.searchToolName || config.readToolName));
  }

  private filterConfiguredEntries(entries: MemoryEntryEntity[]): MemoryEntryEntity[] {
    return entries.filter((entry) => {
      if (entry.memoryStrategy?.kind !== MemoryStrategyKind.EXTERNAL_MCP) return true;
      return this.hasExternalMcpConfig(entry.memoryStrategy.config);
    });
  }
}
