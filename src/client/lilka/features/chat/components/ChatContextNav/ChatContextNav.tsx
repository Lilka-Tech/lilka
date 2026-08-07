import { useMemo } from 'react';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';

export type ChatCategory = 'all' | 'pinned' | 'recent' | 'archived' | 'by-agent';

const CHAT_CATEGORIES: ContextNavItem[] = [
  { id: 'all', label: 'Conversas', icon: 'Chat' },
  { id: 'pinned', label: 'Fixadas', icon: 'Pin' },
  { id: 'recent', label: 'Recentes', icon: 'Clock' },
  { id: 'archived', label: 'Arquivadas', icon: 'Archive' },
  { id: 'by-agent', label: 'Por agente', icon: 'Agents' },
];

export interface ChatContextNavProps {
  activeCategory: ChatCategory;
  onCategoryChange: (category: ChatCategory) => void;
  counts?: Partial<Record<ChatCategory, number>>;
}

export function ChatContextNav({ activeCategory, onCategoryChange, counts }: ChatContextNavProps) {
  const categoriesWithCounts = useMemo(
    () =>
      CHAT_CATEGORIES.map((item) => ({
        ...item,
        count: counts?.[item.id as ChatCategory],
      })),
    [counts],
  );

  return (
    <ContextNav
      items={categoriesWithCounts}
      activeId={activeCategory}
      onSelect={(id) => onCategoryChange(id as ChatCategory)}
      ariaLabel="Filtros de conversas"
    />
  );
}
