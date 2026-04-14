import type React from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/molecules/EmptyState';
import type { McpListItem } from '../types';

interface McpSettingsProps {
  mcps: McpListItem[] | undefined;
  isLoading: boolean;
  editingId: string | null;
  onEdit: (mcp: McpListItem) => void;
  onDelete: (id: string, name: string) => void;
  onNew: () => void;
}

const McpSkeleton: React.FC = () => (
  <div className="mcps-list-pane">
    <div className="settings-skeleton" style={{ width: '50%', height: '20px' }} />
    {[1, 2].map((i) => (
      <div key={i} className="settings-skeleton settings-skeleton-card" />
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
    <div className="mcps-list-pane">
      <div className="mcps-list-header">
        <Typography variant="title" className="section-title">
          Servidores MCP
        </Typography>
        <Button variant="secondary" size="sm" onClick={onNew}>
          + Novo
        </Button>
      </div>
      {isLoading ? (
        <McpSkeleton />
      ) : mcps && mcps.length > 0 ? (
        <div className="mcps-list">
          {mcps.map((mcp) => (
            <Card
              key={mcp.id}
              variant="outlined"
              className={`mcp-list-item-card ${editingId === mcp.id ? 'active' : ''}`}
              onClick={() => onEdit(mcp)}
            >
              <div className="mcp-list-item-content">
                <div className="mcp-list-item-info">
                  <Typography variant="body" className="mcp-item-name">
                    {mcp.name}
                  </Typography>
                  <Typography variant="label" color="surface-variant">
                    {mcp.transport?.toUpperCase()}
                  </Typography>
                </div>
                <button
                  type="button"
                  className="mcp-delete-btn"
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
