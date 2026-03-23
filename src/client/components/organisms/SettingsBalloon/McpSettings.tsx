import type React from 'react';
import { Button } from '../../atoms/Button/Button';
import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';

interface McpListItem {
  id: string;
  name: string;
  transport?: string | null;
  command?: string | string[] | null;
  args?: string | string[] | null;
  url?: string | null;
  envData?: Record<string, string> | null;
}

interface McpSettingsProps {
  mcps: McpListItem[] | undefined;
  isLoading: boolean;
  editingId: string | null;
  onEdit: (mcp: McpListItem) => void;
  onDelete: (id: string, name: string) => void;
  onNew: () => void;
}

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
        <Typography variant="body" color="surface-variant">
          Carregando...
        </Typography>
      ) : mcps && mcps.length > 0 ? (
        <div className="mcps-list">
          {mcps.map((mcp) => (
            <div
              key={mcp.id}
              className={`mcp-list-item ${editingId === mcp.id ? 'active' : ''}`}
              onClick={() => onEdit(mcp)}
            >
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
          ))}
        </div>
      ) : (
        <Typography variant="body" color="surface-variant">
          Nenhum MCP configurado.
        </Typography>
      )}
    </div>
  );
};
