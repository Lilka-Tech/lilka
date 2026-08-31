import { Injectable } from '@nestjs/common';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { MemoryRepository, type MemoryScope } from '../repositories/memory.repository';

export type BuildMemoryContextInput = {
  userProfileId?: string | null;
  projectId?: string | null;
  conversationId?: string | null;
  query?: string;
};

const SCOPE_PRECEDENCE: MemoryScopeType[] = [MemoryScopeType.PROJECT, MemoryScopeType.USER];

@Injectable()
export class MemoryContextService {
  constructor(private readonly repository: MemoryRepository) {}

  async build(input: BuildMemoryContextInput): Promise<string> {
    const scopes = this.toScopes(input);
    if (scopes.length === 0) return '';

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

    const sections: string[] = [];
    const activeScopeLines: string[] = [];

    for (const { scope, setting, profile, memories } of results) {
      if (setting?.enabled === false) continue;
      if ((!profile?.active || !profile.content.trim()) && memories.length === 0) continue;

      activeScopeLines.push(this.formatActiveScope(scope));
      const visibility = scope.scopeType === MemoryScopeType.USER ? 'Privada · Usuário' : 'Compartilhada · Projeto';
      const lines = [`### ${visibility}${scope.scopeId ? ` [${scope.scopeId}]` : ''}`];

      if (profile?.active && profile.content.trim()) {
        lines.push(`#### Memória principal (injetada — siga estas diretrizes)${profile.id ? ` [profile=${profile.id}; version=${profile.version ?? 1}]` : ''}`);
        lines.push(profile.content.trim());
      }

      if (memories.length > 0) {
        const label = '#### Memórias granulares relevantes (amostra — use query_memories para buscar mais)';
        lines.push(label);
        for (const memory of memories) {
          lines.push(`- **${memory.title}**: ${memory.content}`);
        }
      }

      sections.push(lines.join('\n\n'));
    }

    if (sections.length === 0) return '';

    return [
      '# MemPalace — contexto de memória desta execução',
      '',
      '## Escopos ativos',
      ...activeScopeLines.map((line) => `- ${line}`),
      '',
      '## Como usar',
      '- **Memória principal**: diretrizes consolidadas e obrigatórias para este contexto.',
      '- **Memórias granulares abaixo**: amostra recente ou relacionada ao pedido atual. Não é o arquivo completo.',
      '- **Busca adicional**: quando precisar de fatos, decisões ou correções que não aparecem abaixo, chame `query_memories` ou `search_memories` filtrando pelo escopo adequado.',
      '- **Separação obrigatória**: memória privada do usuário e memória compartilhada do projeto são fontes independentes; não transfira conteúdo entre elas.',
      '- **Precedência em conflito**: regras específicas do projeto prevalecem somente dentro desse projeto; preferências privadas do usuário não se tornam regras compartilhadas.',
      '',
      '## Conteúdo por escopo',
      ...sections,
    ].join('\n');
  }

  private formatActiveScope(scope: MemoryScope): string {
    const label = scope.scopeId ? `${scope.scopeType}/${scope.scopeId}` : `${scope.scopeType}/global`;
    const precedence = SCOPE_PRECEDENCE.indexOf(scope.scopeType);
    const rank = precedence >= 0 ? SCOPE_PRECEDENCE.length - precedence : 0;
    return `${label} (prioridade ${rank})`;
  }

  private toScopes(input: BuildMemoryContextInput): MemoryScope[] {
    const scopes: Array<MemoryScope | null> = [
      input.userProfileId ? { scopeType: MemoryScopeType.USER, scopeId: input.userProfileId } : null,
      input.projectId ? { scopeType: MemoryScopeType.PROJECT, scopeId: input.projectId } : null,
    ];
    return scopes.filter((scope): scope is MemoryScope => Boolean(scope));
  }
}
