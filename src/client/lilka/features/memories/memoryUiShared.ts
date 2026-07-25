import type { CSSProperties } from 'react';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

export const MEMORY_MANAGER_AGENT_NAME = 'Memory Manager';
export const MEMORY_EXTRACTION_AGENCY_NAME = 'Memory Extraction';

export const memoryGranularProductHint =
  'Somente leitura. Uma amostra entra no prompt automaticamente; os agentes podem buscar mais entradas durante a conversa.';

export const memoryGranularExplainerHint =
  'Fatos, decisões e correções pesquisáveis. Uma amostra recente ou relevante entra no prompt; o restante fica disponível para busca pelos agentes.';

export type MemoryContentSummary = {
  label: string;
  detail: string;
  color: string;
  bgColor: string;
  isEmpty: boolean;
};

export function describeMemoryContentSummary(params: { loading: boolean; hasMainMemory: boolean; granularCount: number }): MemoryContentSummary {
  const { loading, hasMainMemory, granularCount } = params;

  if (loading) {
    return {
      label: 'Verificando memórias…',
      detail: 'Consultando memória principal e entradas granulares deste escopo.',
      color: 'var(--lk-fg-3)',
      bgColor: 'var(--lk-bg-2)',
      isEmpty: false,
    };
  }

  if (hasMainMemory && granularCount > 0) {
    return {
      label: 'Memórias disponíveis',
      detail: `Memória principal ativa e ${granularCount} ${granularCount === 1 ? 'entrada granular' : 'entradas granulares'}.`,
      color: 'var(--lk-ok)',
      bgColor: 'color-mix(in oklab, var(--lk-ok) 12%, transparent)',
      isEmpty: false,
    };
  }

  if (hasMainMemory) {
    return {
      label: 'Memória principal ativa',
      detail: 'Diretrizes consolidadas prontas para injeção. Ainda sem entradas granulares neste escopo.',
      color: 'var(--lk-ok)',
      bgColor: 'color-mix(in oklab, var(--lk-ok) 12%, transparent)',
      isEmpty: false,
    };
  }

  if (granularCount > 0) {
    return {
      label: 'Consolidação pendente',
      detail: `${granularCount} ${granularCount === 1 ? 'entrada granular registrada' : 'entradas granulares registradas'}, mas o Memory Manager ainda não consolidou a memória principal.`,
      color: 'var(--lk-warn)',
      bgColor: 'color-mix(in oklab, var(--lk-warn) 12%, transparent)',
      isEmpty: false,
    };
  }

  return {
    label: 'Nenhuma memória neste escopo',
    detail: 'A sincronização pode estar em dia mesmo sem conteúdo. Converse no projeto para extrair fatos e aguarde o Memory Manager consolidar.',
    color: 'var(--lk-fg-3)',
    bgColor: 'var(--lk-bg-2)',
    isEmpty: true,
  };
}

export const memoryPanelStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

export const memoryScrollStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  overflowX: 'hidden',
};

export const memoryContentStyle: CSSProperties = {
  padding: '20px clamp(16px, 4vw, 28px)',
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
  minWidth: 0,
  maxWidth: 820,
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

export const memoryCardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  padding: 14,
};

export const memoryEntryStyle: CSSProperties = {
  padding: '10px 12px',
  borderRadius: 8,
  border: '1px solid var(--lk-divider)',
  background: 'var(--lk-bg-2)',
};

export const memoryLabelStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: 0.3,
};

export const memorySectionTitleStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--lk-fg)',
};

export const scopeTypeLabels: Record<MemoryScopeType, string> = {
  [MemoryScopeType.USER]: 'Usuário / global',
  [MemoryScopeType.PROJECT]: 'Projeto',
  [MemoryScopeType.AGENCY]: 'Agência',
  [MemoryScopeType.AGENT]: 'Agente',
  [MemoryScopeType.SKILL]: 'Skill',
  [MemoryScopeType.CONVERSATION]: 'Conversa',
};

export const scopeInjectionHints: Record<MemoryScopeType, string> = {
  [MemoryScopeType.USER]: 'Injetada em todas as conversas e tarefas.',
  [MemoryScopeType.PROJECT]: 'Injetada quando você trabalha dentro deste projeto.',
  [MemoryScopeType.AGENCY]: 'Injetada quando a agência participa da execução.',
  [MemoryScopeType.AGENT]: 'Injetada quando este agente responde ou executa um passo.',
  [MemoryScopeType.SKILL]: 'Injetada quando a skill participa da execução.',
  [MemoryScopeType.CONVERSATION]: 'Injetada apenas nesta conversa.',
};

export function scopeKey(scopeType: MemoryScopeType, scopeId?: string | null): string {
  return `${scopeType}:${scopeId ?? ''}`;
}

export function formatScopeLabel(
  scopeType: MemoryScopeType,
  scopeId: string | null | undefined,
  nameMaps: Partial<Record<MemoryScopeType, Map<string, string>>>,
): string {
  if (scopeType === MemoryScopeType.USER) return scopeTypeLabels[MemoryScopeType.USER];
  const name = scopeId ? nameMaps[scopeType]?.get(scopeId) : null;
  if (name) return name;
  if (scopeType === MemoryScopeType.AGENT) return scopeId ? `Agente ${scopeId.slice(0, 8)}…` : 'Agente';
  if (scopeType === MemoryScopeType.AGENCY) return scopeId ? `Agência ${scopeId.slice(0, 8)}…` : 'Agência';
  if (scopeType === MemoryScopeType.PROJECT) return scopeId ? `Projeto ${scopeId.slice(0, 8)}…` : 'Projeto';
  if (scopeType === MemoryScopeType.SKILL) return scopeId ? `Skill ${scopeId.slice(0, 8)}…` : 'Skill';
  if (scopeType === MemoryScopeType.CONVERSATION) return scopeId ? `Conversa ${scopeId.slice(0, 8)}…` : 'Conversa';
  return `${scopeType}${scopeId ? ` ${scopeId}` : ''}`;
}
