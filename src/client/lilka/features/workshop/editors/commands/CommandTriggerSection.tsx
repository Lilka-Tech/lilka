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
  maxWidth: 'var(--lk-content-max)',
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

const helpTextStyle: CSSProperties = {
  margin: 0,
  fontSize: 12,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.5,
};

const slugPreviewStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  alignSelf: 'flex-start',
  fontFamily: 'monospace',
  fontSize: 14,
  fontWeight: 600,
  color: 'var(--lk-fg)',
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  padding: '6px 10px',
};

const inputWrapStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'stretch',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  overflow: 'hidden',
};

const inputPrefixStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  padding: '0 10px',
  fontFamily: 'monospace',
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--lk-fg-3)',
  background: 'var(--lk-bg)',
  borderRight: '1px solid var(--lk-border)',
};

const inputStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  border: 'none',
  outline: 'none',
  background: 'transparent',
  color: 'var(--lk-fg)',
  padding: '10px 12px',
  fontSize: 13,
  fontFamily: 'monospace',
};

const labelStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
};

const usageListStyle: CSSProperties = {
  margin: '4px 0 0',
  padding: '0 0 0 18px',
  fontSize: 12,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.6,
};

type CommandData = { id: string; name: string; description?: string | null; inputTemplate?: string | null };

interface CommandTriggerSectionProps {
  command: CommandData;
  projectId: string;
  onNavigate?: (section: string) => void;
  toast?: { showSuccess: (msg: string) => void };
}

/**
 * Command Invocation section. Explains how the command is invoked via the "/"
 * selector and lets the user rename the command (which is also its invocation slug).
 */
export function CommandTriggerSection({ command, projectId, onNavigate, toast }: CommandTriggerSectionProps) {
  const [name, setName] = useState(command.name);
  const [nameFocused, setNameFocused] = useState(false);
  const utils = trpc.useUtils();
  const updateMutation = trpc.commandRouter.updateCommand.useMutation({
    onSuccess: () => {
      toast?.showSuccess(uiText('components.command.updated.b064e1'));
      void utils.commandRouter.queryCommands.invalidate({ projectId });
    },
  });

  const trimmed = name.trim();
  const isDirty = trimmed !== command.name;
  const isValid = trimmed.length > 0;
  const slug = `/${(isValid ? trimmed : command.name).toLocaleLowerCase()}`;

  const handleSave = () => {
    if (!isDirty || !isValid) return;
    updateMutation.mutate({ id: command.id, projectId, name: trimmed });
  };

  return (
    <div style={rootStyle}>
      {/* How to invoke */}
      <div style={cardStyle}>
        <div style={{ ...cardHeaderStyle, paddingBottom: 0 }}>
          <span style={cardTitleStyle}>{uiText('workshop.command.invocation.how.title')}</span>
        </div>
        <div style={cardBodyStyle}>
          <p style={helpTextStyle}>{uiText('workshop.command.invocation.how.intro')}</p>
          <span style={slugPreviewStyle}>
            <Icon name="Terminal" size="sm" />
            {slug}
          </span>
          <ul style={usageListStyle}>
            <li>{uiText('workshop.command.invocation.usage.chat')}</li>
            <li>{uiText('workshop.command.invocation.usage.agency')}</li>
            <li>{uiText('workshop.command.invocation.usage.prompt')}</li>
          </ul>
          <p style={helpTextStyle}>{uiText('workshop.command.invocation.how.note')}</p>
        </div>
      </div>

      {/* Rename / invocation slug */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <span style={cardTitleStyle}>{uiText('workshop.command.invocation.name.title')}</span>
          <Button
            variant="primary"
            size="sm"
            disabled={!isDirty || !isValid || updateMutation.isPending}
            onClick={handleSave}
            style={{ height: 28, fontSize: 11 }}
          >
            <Icon name="Check" size="sm" />
            {updateMutation.isPending ? uiText('common.saving') : uiText('chat.save.93bf2d')}
          </Button>
        </div>
        <div style={cardBodyStyle}>
          <label style={labelStyle} htmlFor="command-invocation-name">
            {uiText('workshop.command.invocation.name.label')}
          </label>
          <div
            style={{
              ...inputWrapStyle,
              ...(nameFocused ? { borderColor: 'var(--lk-accent)', boxShadow: '0 0 0 2px var(--lk-accent-ring)' } : null),
            }}
          >
            <span style={inputPrefixStyle}>/</span>
            <input
              id="command-invocation-name"
              style={inputStyle}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onFocus={() => setNameFocused(true)}
              onBlur={() => setNameFocused(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSave();
              }}
              placeholder={uiText('workshop.command.invocation.name.placeholder')}
              aria-label={uiText('workshop.command.invocation.name.label')}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <p style={helpTextStyle}>{uiText('workshop.command.invocation.name.help')}</p>
          {!isValid && (
            <InlineStatus tone="error" compact>
              {uiText('workshop.command.invocation.name.required')}
            </InlineStatus>
          )}
          {updateMutation.isError && (
            <InlineStatus tone="error" compact>
              {updateMutation.error?.message ?? uiText('workshop.failed.to.save.564e56')}
            </InlineStatus>
          )}
          {updateMutation.isSuccess && !isDirty && (
            <InlineStatus tone="success" compact>
              {uiText('components.command.updated.b064e1')}
            </InlineStatus>
          )}
        </div>
      </div>

      {onNavigate && (
        <div>
          <Button variant="ghost" size="sm" onClick={() => onNavigate('implementation')} style={{ fontSize: 11 }}>
            <Icon name="Code" size="sm" />
            {uiText('workshop.open.implementation.1a28de')}
          </Button>
        </div>
      )}
    </div>
  );
}
