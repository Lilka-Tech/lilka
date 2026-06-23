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
    if (scopes.length === 0) return '';

    const results = await Promise.all(
      scopes.map(async (scope) => {
        const [setting, profile, memories] = await Promise.all([
          this.repository.findScopeSetting(scope),
          this.repository.findProfile(scope),
          this.repository.queryMemories({ ...scope, active: true, take: 5 }),
        ]);
        return { scope, setting, profile, memories };
      }),
    );

    const sections: string[] = [];

    for (const { scope, setting, profile, memories } of results) {
      if (setting?.enabled === false) continue;
      if ((!profile?.active || !profile.content.trim()) && memories.length === 0) continue;

      const lines = [`### Escopo: ${scope.scopeType}${scope.scopeId ? `/${scope.scopeId}` : ''}`];

      if (profile?.active && profile.content.trim()) {
        lines.push('#### Memória Consolidada (Diretrizes & Metodologia)');
        lines.push(profile.content.trim());
      }

      if (memories.length > 0) {
        lines.push('#### Memórias Granulares Recentes (Contexto Imediato)');
        for (const memory of memories) {
          lines.push(`- **${memory.title}**: ${memory.content}`);
        }
      }

      sections.push(lines.join('\n\n'));
    }

    if (sections.length === 0) return '';
    return [
      '# Arquivo de memória principal do contexto atual',
      'Use estas memórias como complemento obrigatório do system prompt. Elas descrevem preferências, convenções, decisões arquiteturais e correções duráveis para os escopos ativos.',
      'Siga estritamente as diretrizes da "Memória Consolidada" e use as "Memórias Granulares Recentes" para entender o trabalho em andamento e decisões tomadas ultimamente.',
      'Quando houver conflito, prefira o escopo mais específico para a execução atual: agente > agência > projeto > usuário/global.',
      ...sections,
    ].join('\n\n');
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
