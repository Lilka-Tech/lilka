import type React from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Button } from '@/client/lilka/components/ui/button';
import { Switch } from '@/client/lilka/components/ui/switch';
import { cn } from '@/client/lilka/lib/utils';
import type { McpFormState } from './types';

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

const TRANSPORT_BTN_BASE =
  'flex-1 cursor-pointer rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-surface-container-high px-[var(--spacing-4)] py-[var(--spacing-2)] text-[length:var(--text-xs)] font-medium text-[var(--on-surface-variant)] transition-[border-color,background,color] duration-[var(--transition-fast)]';
const TRANSPORT_BTN_ACTIVE =
  'border-accent bg-[var(--accent-container)] text-[var(--on-primary-container)]';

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
    <div className="flex flex-col gap-[var(--spacing-4)]">
      <div className="flex items-center justify-between">
        <Typography variant="title">{editingId ? 'Editar MCP' : 'Novo MCP'}</Typography>
        <div className="flex items-center gap-[var(--spacing-2)]">
          <Typography variant="label" color="surface-variant">
            JSON
          </Typography>
          <Switch checked={useJsonMode} onCheckedChange={onJsonModeToggle} />
        </div>
      </div>

      {useJsonMode ? (
        <Card variant="outlined" className="p-[var(--spacing-4)]">
          <div className="flex flex-col gap-[var(--spacing-2)]">
            <label htmlFor="mcp-json">
              <Typography variant="label">Configuracao JSON</Typography>
              <textarea
                id="mcp-json"
                className="box-border w-full resize-y rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-surface-container-low p-[var(--spacing-3)] font-[var(--font-family-mono)] text-[length:var(--text-xs)] text-[var(--on-surface)] outline-none transition-colors duration-[var(--transition-fast)] focus:border-accent"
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
        <Card variant="outlined" className="p-[var(--spacing-4)]">
          <div className="flex flex-col gap-[var(--spacing-4)]">
            <FormField
              label="Nome"
              placeholder="github-mcp"
              id="mcp-name"
              value={formState.name}
              onChange={(e) => onFormChange({ name: e.target.value })}
              required
            />

            <div className="flex flex-col gap-[var(--spacing-2)]">
              <Typography variant="label">Transporte</Typography>
              <div className="flex gap-[var(--spacing-2)]">
                <button
                  className={cn(
                    TRANSPORT_BTN_BASE,
                    formState.transport === 'stdio' && TRANSPORT_BTN_ACTIVE,
                  )}
                  onClick={() => onFormChange({ transport: 'stdio' })}
                  type="button"
                >
                  STDIO
                </button>
                <button
                  className={cn(
                    TRANSPORT_BTN_BASE,
                    formState.transport === 'sse' && TRANSPORT_BTN_ACTIVE,
                  )}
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

      <div className="mt-[var(--spacing-2)] flex justify-end gap-[var(--spacing-3)]">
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
