import { type CSSProperties, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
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
      toast.showSuccess(uiText('components.command.updated.b064e1'));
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
            {updateMutation.isPending ? uiText('common.saving') : uiText('chat.save.93bf2d')}
          </Button>
        </div>
        <div style={cardBodyStyle}>
          <textarea
            style={textareaStyle}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={uiText('components.define.the.command.input.template.9d9401')}
            aria-label={uiText('components.command.input.template.4d9f15')}
          />
          <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--lk-fg-3)', lineHeight: 1.5 }}>
            {uiText('workshop.all.occurrences.of.674895')} <code>{'{{input}}'}</code>{' '}
            {uiText('workshop.receive.the.message.input.without.this.marker.input.is.e52b22')}
          </p>
          {updateMutation.isError && (
            <InlineStatus tone="error" compact>
              {updateMutation.error?.message ?? uiText('workshop.failed.to.save.564e56')}
            </InlineStatus>
          )}
        </div>
      </div>
    </div>
  );
}
