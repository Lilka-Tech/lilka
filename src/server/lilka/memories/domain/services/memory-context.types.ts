import type { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

export type MemoryContextProfile = {
  id: string;
  version: number;
  content: string;
};

export type MemoryContextEntry = {
  id: string;
  title: string;
  content: string;
};

export type MemoryScopeContext = {
  scopeType: MemoryScopeType;
  scopeId: string;
  profile?: MemoryContextProfile;
  entries: MemoryContextEntry[];
};

export type MemoryContextBundle = {
  userMemory?: MemoryScopeContext;
  projectMemory?: MemoryScopeContext;
};

export const EMPTY_MEMORY_CONTEXT: MemoryContextBundle = {};

export function hasMemoryContext(bundle?: MemoryContextBundle | null): boolean {
  return Boolean(bundle?.userMemory || bundle?.projectMemory);
}

export function renderMemoryScopeContext(scope: MemoryScopeContext): string {
  const visibility = scope.scopeType === 'user' ? 'Privada · Usuário' : 'Compartilhada · Projeto';
  const lines = [`### ${visibility} [${scope.scopeId}]`];

  if (scope.profile) {
    lines.push(`#### Memória principal (injetada — siga estas diretrizes) [profile=${scope.profile.id}; version=${scope.profile.version}]`);
    lines.push(scope.profile.content);
  }

  if (scope.entries.length > 0) {
    lines.push('#### Memórias granulares relevantes (amostra — use query_memories para buscar mais)');
    for (const memory of scope.entries) lines.push(`- **${memory.title}**: ${memory.content}`);
  }

  return lines.join('\n\n');
}

/**
 * Renders only memory content that is useful to the model. Scope, profile and
 * entity identifiers are provenance metadata and must not consume the prompt.
 */
export function renderMemoryScopeInstructions(scope: MemoryScopeContext): string {
  const sections: string[] = [];
  if (scope.profile?.content.trim()) sections.push(scope.profile.content.trim());
  if (scope.entries.length > 0) {
    sections.push(scope.entries.map((memory) => `- **${memory.title}**: ${memory.content}`).join('\n'));
  }
  return sections.join('\n\n');
}

export function renderMemoryContextBundle(bundle?: MemoryContextBundle | null): string {
  if (!hasMemoryContext(bundle)) return '';
  const scopes = [bundle?.userMemory, bundle?.projectMemory].filter((scope): scope is MemoryScopeContext => Boolean(scope));
  return [
    '# MemPalace — contexto de memória desta execução',
    '',
    '## Como usar',
    '- **Memória principal**: diretrizes consolidadas e obrigatórias para este contexto.',
    '- **Memórias granulares abaixo**: amostra relacionada ao pedido atual. Não é o arquivo completo.',
    '- **Busca adicional**: use `query_memories` ou `search_memories` filtrando pelo escopo adequado.',
    '- **Separação obrigatória**: memória privada do usuário e memória compartilhada do projeto são fontes independentes.',
    '- **Precedência em conflito**: regras específicas do projeto prevalecem somente dentro desse projeto.',
    '',
    ...scopes.map(renderMemoryScopeContext),
  ].join('\n');
}
