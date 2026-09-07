import { type CSSProperties, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

const rootStyle: CSSProperties = {
  padding: 24,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  maxWidth: 900,
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  overflow: 'hidden',
};

const cardHeaderStyle: CSSProperties = {
  padding: '16px 16px 0',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
};

const cardTitleStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--lk-fg-2)',
};

const cardBodyStyle: CSSProperties = {
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const textareaStyle: CSSProperties = {
  width: '100%',
  minHeight: 200,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '10px 12px',
  fontSize: 12,
  fontFamily: 'monospace',
  resize: 'vertical',
  boxSizing: 'border-box',
};

type CommandData = { id: string; name: string; description?: string | null; inputTemplate?: string | null };

interface CommandImplementationSectionProps {
  command: CommandData;
  projectId: string;
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void };
}

/**
 * Command Implementation section. Edit the input template / implementation.
 */
export function CommandImplementationSection({ command, projectId, toast }: CommandImplementationSectionProps) {
  const [value, setValue] = useState(command.inputTemplate ?? '');
  const utils = trpc.useUtils();
  const updateMutation = trpc.commandRouter.updateCommand.useMutation({
    onSuccess: () => {
      toast.showSuccess('Comando atualizado');
      void utils.commandRouter.queryCommands.invalidate({ projectId });
    },
  });

  const isDirty = value !== (command.inputTemplate ?? '');

  return (
    <div style={rootStyle}>
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <span style={cardTitleStyle}>Input Template</span>
          <Button
            variant="primary"
            size="sm"
            disabled={!isDirty || updateMutation.isPending}
            onClick={() => updateMutation.mutate({ id: command.id, projectId, inputTemplate: value })}
            style={{ height: 28, fontSize: 11 }}
          >
            <Icon name="Check" size="sm" />
            {updateMutation.isPending ? 'Salvando...' : 'Salvar'}
          </Button>
        </div>
        <div style={cardBodyStyle}>
          <textarea
            style={textareaStyle}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Defina o template de input do comando..."
            aria-label="Input template do comando"
          />
          <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--lk-fg-3)', lineHeight: 1.5 }}>
            Todas as ocorrências de <code>{'{{input}}'}</code> recebem a entrada da mensagem. Sem esse marcador, a entrada é acrescentada após o template.
            Se o template ficar vazio, o comando usa seu nome, descrição e a entrada da mensagem.
          </p>
          {updateMutation.isError && (
            <InlineStatus tone="error" compact>
              {updateMutation.error?.message ?? 'Erro ao salvar.'}
            </InlineStatus>
          )}
        </div>
      </div>
    </div>
  );
}
