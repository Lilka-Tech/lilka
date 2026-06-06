import { Injectable } from '@nestjs/common';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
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
      if (setting?.enabled === false) continue;
      const profile = await this.repository.findProfile(scope);
      if (!profile?.active || !profile.content.trim()) continue;
      const lines = [`Scope: ${scope.scopeType}${scope.scopeId ? `/${scope.scopeId}` : ''}`];
      lines.push(`Principal: ${profile.content.trim()}`);
      sections.push(lines.join('\n'));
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
    ];
    return scopes.filter((scope): scope is MemoryScope => Boolean(scope));
  }
}
