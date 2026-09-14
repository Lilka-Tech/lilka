import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { CronScheduleField } from '@/client/lilka/components/molecules/CronScheduleField';
import { inputStyle, textareaStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { t as uiText } from '@/client/lilka/i18n';

const TOOL_FILTER_EVENTS = new Set(['PreToolUse', 'PostToolUse', 'PermissionRequest']);

export type BehaviorHookView = {
  id: string;
  event: string;
  kind: 'native' | 'custom';
  nativeKey?: string | null;
  name: string;
  description: string;
  enabled: boolean;
  matcher?: string | null;
  handlers: Array<{
    type: 'agency' | 'command' | 'mcp_tool';
    workflowMode?: 'simple' | 'complex';
    stepIds?: string[];
    prompt?: string;
    command?: string;
    commandWindows?: string;
    server?: string;
    tool?: string;
    input?: Record<string, string>;
    async?: boolean;
    timeoutSec?: number;
  }>;
  cronExpression?: string | null;
  timezone?: string | null;
};

const panelStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 12,
  background: 'var(--lk-panel)',
  padding: 16,
  display: 'grid',
  gap: 12,
};

const labelStyle: CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)' };

const hintStyle: CSSProperties = { margin: 0, fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)' };

export function parseHookHandlers(handlers: BehaviorHookView['handlers']): { command: string; async: boolean } {
  const command = handlers.find((handler) => handler.type === 'command');
  return {
    command: command?.command ?? '',
    async: Boolean(command?.async),
  };
}

export function buildHookHandlers(command: string, async: boolean): BehaviorHookView['handlers'] {
  return [{ type: 'command', command: command.trim(), async }];
}

type BehaviorHookEventPanelProps = {
  hook: BehaviorHookView;
  eventDescription: string;
  disabled?: boolean;
  onChange: (next: BehaviorHookView) => void;
  onRestoreDefault?: () => void;
};

export function BehaviorHookEventPanel({ hook, eventDescription, disabled = false, onChange, onRestoreDefault }: BehaviorHookEventPanelProps) {
  const { command, async } = parseHookHandlers(hook.handlers);
  const showToolFilter = TOOL_FILTER_EVENTS.has(hook.event);

  const updateHandlers = (patch: Partial<{ command: string; async: boolean }>) => {
    const next = { command, async, ...patch };
    onChange({ ...hook, handlers: buildHookHandlers(next.command, next.async) });
  };

  return (
    <div style={panelStyle}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <p style={hintStyle}>{eventDescription}</p>
        <Toggle
          on={hook.enabled}
          disabled={disabled}
          onChange={(enabled) => onChange({ ...hook, enabled })}
          label={uiText('projects.enabled.in.this.project.fed7de')}
          ariaLabel={uiText('projects.enabled.in.this.project.fed7de')}
        />
      </div>

      {hook.event === 'Cron' ? (
        <CronScheduleField
          expression={hook.cronExpression ?? '0 9 * * *'}
          timezone={hook.timezone ?? ''}
          onExpressionChange={(expression) => onChange({ ...hook, cronExpression: expression })}
          onTimezoneChange={(timezone) => onChange({ ...hook, timezone })}
          disabled={disabled}
        />
      ) : null}

      {showToolFilter ? (
        <label style={{ display: 'grid', gap: 6 }}>
          <span style={labelStyle}>{uiText('projects.hook.tool.filter.a1c020')}</span>
          <input
            style={inputStyle}
            value={hook.matcher ?? ''}
            placeholder={uiText('projects.hook.tool.filter.placeholder.a1c021')}
            onChange={(event) => onChange({ ...hook, matcher: event.target.value || null })}
            disabled={disabled}
          />
          <p style={hintStyle}>{uiText('projects.hook.tool.filter.help.a1c022')}</p>
        </label>
      ) : null}

      <label style={{ display: 'grid', gap: 6 }}>
        <span style={labelStyle}>{uiText('projects.hook.command.a1b2ed')}</span>
        <textarea
          style={{ ...textareaStyle, minHeight: 72, fontFamily: 'var(--lk-ff-mono)' }}
          value={command}
          placeholder={uiText('projects.hook.command.placeholder.a1c011')}
          onChange={(event) => updateHandlers({ command: event.target.value })}
          disabled={disabled}
        />
        <p style={hintStyle}>{uiText('projects.hook.command.help.a1c023')}</p>
      </label>

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--lk-fg-2)' }}>
        <input type="checkbox" checked={async} onChange={(event) => updateHandlers({ async: event.target.checked })} disabled={disabled} />
        {uiText('projects.hook.run.async.a1b2f0')}
      </label>

      {hook.kind === 'native' && onRestoreDefault ? (
        <div>
          <Button type="button" variant="secondary" size="sm" disabled={disabled} onClick={onRestoreDefault}>
            {uiText('projects.restore.default.a1c024')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
