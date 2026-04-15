import type React from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/molecules/EmptyState';
import { Button } from '@/client/lilka/components/ui/button';
import { cn } from '@/client/lilka/lib/utils';
import type { McpListItem } from './types';

interface McpSettingsProps {
  mcps: McpListItem[] | undefined;
  isLoading: boolean;
  editingId: string | null;
  onEdit: (mcp: McpListItem) => void;
  onDelete: (id: string, name: string) => void;
  onNew: () => void;
}

const PANE_CLASS =
  'flex flex-col gap-[var(--spacing-4)] border-r border-[var(--outline-variant)] pr-[var(--spacing-6)]';
const SKELETON_CARD_CLASS =
  'h-[72px] border border-[var(--outline-variant)] rounded-[var(--radius-md)] bg-surface-container-high animate-skeleton-pulse';
const SKELETON_CLASS =
  'min-h-4 mb-[var(--spacing-3)] rounded-[var(--radius-md)] bg-surface-container-high animate-skeleton-pulse';

const McpSkeleton: React.FC = () => (
  <div className={PANE_CLASS}>
    <div className={SKELETON_CLASS} style={{ width: '50%', height: '20px' }} />
    {[1, 2].map((i) => (
      <div key={i} className={SKELETON_CARD_CLASS} />
    ))}
  </div>
);

export const McpSettings: React.FC<McpSettingsProps> = ({
  mcps,
  isLoading,
  editingId,
  onEdit,
  onDelete,
  onNew,
}) => {
  return (
    <div className={PANE_CLASS}>
      <div className="mb-[var(--spacing-2)] flex items-center justify-between">
        <Typography variant="title">Servidores MCP</Typography>
        <Button variant="secondary" size="sm" onClick={onNew}>
          + Novo
        </Button>
      </div>
      {isLoading ? (
        <McpSkeleton />
      ) : mcps && mcps.length > 0 ? (
        <div className="flex flex-col gap-[var(--spacing-2)]">
          {mcps.map((mcp) => (
            <Card
              key={mcp.id}
              variant="outlined"
              className={cn(
                'group cursor-pointer px-[var(--spacing-4)] py-[var(--spacing-3)]',
                editingId === mcp.id && 'border-accent bg-[var(--accent-container)]',
              )}
              onClick={() => onEdit(mcp)}
            >
              <div className="flex w-full items-center justify-between">
                <div className="flex flex-col gap-[2px] overflow-hidden">
                  <Typography
                    variant="body"
                    className="overflow-hidden text-ellipsis whitespace-nowrap"
                  >
                    {mcp.name}
                  </Typography>
                  <Typography variant="label" color="surface-variant">
                    {mcp.transport?.toUpperCase()}
                  </Typography>
                </div>
                <button
                  type="button"
                  className="flex shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border-none bg-transparent p-[var(--spacing-1-5)] text-[var(--on-surface-variant)] opacity-40 transition-[opacity,color,background] duration-[var(--transition-fast)] hover:bg-[var(--error-container)] hover:text-[var(--error)] group-hover:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(mcp.id, mcp.name);
                  }}
                >
                  <Icon name="x" size={14} />
                </button>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState
          icon="network"
          title="Nenhum MCP configurado"
          subtitle="Adicione um servidor MCP para conectar ferramentas externas."
        />
      )}
    </div>
  );
};
