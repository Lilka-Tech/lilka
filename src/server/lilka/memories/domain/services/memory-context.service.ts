import { Injectable } from '@nestjs/common';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { MemoryRepository, type MemoryScope } from '../repositories/memory.repository';
import type { MemoryContextBundle, MemoryScopeContext } from './memory-context.types';

export type BuildMemoryContextInput = {
  userProfileId?: string | null;
  projectId?: string | null;
  conversationId?: string | null;
  query?: string;
};

@Injectable()
export class MemoryContextService {
  constructor(private readonly repository: MemoryRepository) {}

  async build(input: BuildMemoryContextInput): Promise<MemoryContextBundle> {
    const scopes = this.toScopes(input);
    if (scopes.length === 0) return {};

    const searchTerm = input.query?.trim();
    const results = await Promise.all(
      scopes.map(async (scope) => {
        const setting = await this.repository.findScopeSetting(scope);
        const maxEntries = setting?.maxContextEntries ?? 12;
        const profile = await this.repository.findProfile(scope);
        const memories = searchTerm ? await this.repository.queryMemories({ ...scope, active: true, query: searchTerm, take: maxEntries }) : [];
        return { scope, setting, profile, memories, maxEntries };
      }),
    );

    const bundle: MemoryContextBundle = {};

    for (const { scope, setting, profile, memories } of results) {
      if (setting?.enabled === false) continue;
      if ((!profile?.active || !profile.content.trim()) && memories.length === 0) continue;

      const scopeContext: MemoryScopeContext = {
        scopeType: scope.scopeType,
        scopeId: scope.scopeId as string,
        ...(profile?.active && profile.content.trim() ? { profile: { id: profile.id, version: profile.version ?? 1, content: profile.content.trim() } } : {}),
        entries: memories.map((memory) => ({ id: memory.id, title: memory.title, content: memory.content })),
      };
      if (scope.scopeType === MemoryScopeType.USER) bundle.userMemory = scopeContext;
      if (scope.scopeType === MemoryScopeType.PROJECT) bundle.projectMemory = scopeContext;
    }
    return bundle;
  }

  private toScopes(input: BuildMemoryContextInput): MemoryScope[] {
    const scopes: Array<MemoryScope | null> = [
      input.userProfileId ? { scopeType: MemoryScopeType.USER, scopeId: input.userProfileId } : null,
      input.projectId ? { scopeType: MemoryScopeType.PROJECT, scopeId: input.projectId } : null,
    ];
    return scopes.filter((scope): scope is MemoryScope => Boolean(scope));
  }
}
