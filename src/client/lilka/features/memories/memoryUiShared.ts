import type { CSSProperties } from 'react';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

export const MEMORY_MANAGER_AGENT_NAME = 'Memory Manager';
export const MEMORY_EXTRACTION_AGENCY_NAME = 'Memory Extraction';

export const memoryPanelStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

export const memoryScrollStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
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
