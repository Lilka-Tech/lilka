import type { CSSProperties } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

export const MEMORY_MANAGER_AGENT_NAME = 'Operational Memory Curator';
export const INVESTIGATIVE_MEMORY_AGENT_NAME = 'Investigative Memory Archivist';
export const MEMORY_EXTRACTION_AGENCY_NAME = 'Memory Extraction';

export const memoryGranularProductHint = uiText('memories.ai.memory.injects.relevant.operational.context.mempalace.remains.available.700a6d');

export const memoryGranularExplainerHint = uiText('memories.detailed.evidence.chronology.decisions.and.corrections.stay.in.mempalace.2cbfee');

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
  [MemoryScopeType.USER]: uiText('console.my.memory.c4baca'),
  [MemoryScopeType.PROJECT]: uiText('memories.project.memory.98a4a4'),
};

export const scopeInjectionHints: Record<MemoryScopeType, string> = {
  [MemoryScopeType.USER]: uiText('components.private.follows.the.account.and.never.enters.the.harness.fd19b4'),
  [MemoryScopeType.PROJECT]: uiText('memories.owned.by.the.project.stored.in.lilka.memory.and.87c528'),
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
  if (scopeType === MemoryScopeType.PROJECT)
    return scopeId ? uiText('memories.project.49dbee', { value0: scopeId.slice(0, 8) }) : uiText('console.project.a29580');
  return `${scopeType}${scopeId ? ` ${scopeId}` : ''}`;
}
