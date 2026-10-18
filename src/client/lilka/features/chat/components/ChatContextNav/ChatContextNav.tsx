import { useMemo } from 'react';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { t as uiText } from '@/client/lilka/i18n';

export type ChatCategory = 'all' | 'by-agent';

const CHAT_CATEGORIES: ContextNavItem[] = [
  { id: 'all', label: uiText('components.all.8a3c34'), icon: 'Chat' },
  { id: 'by-agent', label: uiText('chat.by.agent.17de87'), icon: 'Agents' },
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
      ariaLabel={uiText('components.conversation.filters.3ee526')}
    />
  );
}
