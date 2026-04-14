import type React from 'react';

import { Button } from '@/client/lilka/components/atoms/Button';
import { Toggle } from '@/client/lilka/components/atoms/Toggle/Toggle';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import type { McpFormState } from '../types';

interface McpFormProps {
  editingId: string | null;
  formState: McpFormState;
  useJsonMode: boolean;
  jsonError: string;
  isPending: boolean;
  onFormChange: (state: Partial<McpFormState>) => void;
  onJsonModeToggle: () => void;
  onSave: () => void;
  onCancel: () => void;
}

export const McpForm: React.FC<McpFormProps> = ({
  editingId,
  formState,
  useJsonMode,
  jsonError,
  isPending,
  onFormChange,
  onJsonModeToggle,
  onSave,
  onCancel,
}) => {
  return (
    <div className="mcps-form-pane">
      <div className="mcp-form-header">
        <Typography variant="title" className="section-title">
          {editingId ? 'Editar MCP' : 'Novo MCP'}
        </Typography>
        <div className="json-toggle">
          <Typography variant="label" color="surface-variant">
            JSON
          </Typography>
          <Toggle checked={useJsonMode} onChange={onJsonModeToggle} size="sm" />
        </div>
      </div>

      {useJsonMode ? (
        <Card variant="outlined" className="mcp-form-section">
          <div className="json-editor-wrap">
            <label htmlFor="mcp-json">
              <Typography variant="label" className="field-label">
                Configuracao JSON
              </Typography>
              <textarea
                id="mcp-json"
                className="lilka-textarea json-textarea"
                placeholder={'{\n  "name": "...",\n  "transport": "...",\n  ...\n}'}
                value={formState.jsonRaw}
                onChange={(e) => onFormChange({ jsonRaw: e.target.value })}
                rows={10}
              />
            </label>
            {jsonError && (
              <Typography variant="label" color="error">
                {jsonError}
              </Typography>
            )}
            <Typography variant="label" color="surface-variant">
              Cole o JSON de configuracao diretamente
            </Typography>
          </div>
        </Card>
      ) : (
        <Card variant="outlined" className="mcp-form-section">
          <div className="settings-form">
            <FormField
              label="Nome"
              placeholder="github-mcp"
              id="mcp-name"
              value={formState.name}
              onChange={(e) => onFormChange({ name: e.target.value })}
              required
            />

            <div className="transport-select-wrap">
              <Typography variant="label" className="field-label">
                Transporte
              </Typography>
              <div className="transport-options">
                <button
                  className={`transport-btn ${formState.transport === 'stdio' ? 'active' : ''}`}
                  onClick={() => onFormChange({ transport: 'stdio' })}
                  type="button"
                >
                  STDIO
                </button>
                <button
                  className={`transport-btn ${formState.transport === 'sse' ? 'active' : ''}`}
                  onClick={() => onFormChange({ transport: 'sse' })}
                  type="button"
                >
                  SSE
                </button>
              </div>
            </div>

            {formState.transport === 'sse' ? (
              <FormField
                label="URL"
                placeholder="http://localhost:8080/mcp"
                id="mcp-url"
                value={formState.url}
                onChange={(e) => onFormChange({ url: e.target.value })}
                required
              />
            ) : (
              <>
                <FormField
                  label="Comando"
                  placeholder="npx"
                  id="mcp-command"
                  value={formState.command}
                  onChange={(e) => onFormChange({ command: e.target.value })}
                />
                <FormField
                  label="Argumentos (separados por espaco)"
                  placeholder="arg1 arg2 arg3"
                  id="mcp-args"
                  value={formState.args}
                  onChange={(e) => onFormChange({ args: e.target.value })}
                  helperText="Separados por espaco"
                />
                <FormField
                  label="Variaveis de Ambiente (JSON)"
                  placeholder='{"KEY": "value"}'
                  id="mcp-env"
                  value={formState.envData}
                  onChange={(e) => onFormChange({ envData: e.target.value })}
                  helperText="Objeto JSON com pares chave/valor"
                />
              </>
            )}
          </div>
        </Card>
      )}

      <div className="mcp-form-actions">
        <Button variant="cancel" onClick={onCancel}>
          Cancelar
        </Button>
        <Button variant="primary" onClick={onSave} disabled={isPending}>
          {editingId ? 'Atualizar' : 'Criar'}
        </Button>
      </div>
    </div>
  );
};
