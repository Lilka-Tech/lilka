import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { CronScheduleField } from '@/client/lilka/components/molecules/CronScheduleField';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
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
    type: 'agency' | 'behavior' | 'command' | 'mcp_tool';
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

export function parseAgencyHookHandlers(handlers: BehaviorHookView['handlers']): { async: boolean } {
  const behavior = handlers.find((handler) => handler.type === 'behavior');
  return { async: behavior?.async ?? true };
}

export function buildAgencyHookHandlers(async: boolean): BehaviorHookView['handlers'] {
  return [{ type: 'behavior', async }];
}

export function parseSessionContextHandlers(handlers: BehaviorHookView['handlers']): { command: string; async: boolean } {
  const command = handlers.find((handler) => handler.type === 'command');
  return {
    command: command?.command ?? '@lilka/session-context',
    async: Boolean(command?.async),
  };
}

export function buildSessionContextHandlers(command: string, async: boolean): BehaviorHookView['handlers'] {
  return [{ type: 'command', command: command.trim(), async }];
}

type BehaviorHookEventPanelProps = {
  hook: BehaviorHookView;
  eventDescription: string;
  behaviorLabel?: string;
  mode: 'agency' | 'session-context';
  disabled?: boolean;
  onChange: (next: BehaviorHookView) => void;
  onRestoreDefault?: () => void;
};

export function BehaviorHookEventPanel({
  hook,
  eventDescription,
  behaviorLabel = 'behavior',
  mode,
  disabled = false,
  onChange,
  onRestoreDefault,
}: BehaviorHookEventPanelProps) {
  const agency = parseAgencyHookHandlers(hook.handlers);
  const session = parseSessionContextHandlers(hook.handlers);
  const showToolFilter = TOOL_FILTER_EVENTS.has(hook.event);

  const updateAgencyAsync = (async: boolean) => {
    onChange({ ...hook, handlers: buildAgencyHookHandlers(async) });
  };

  const updateSessionHandlers = (patch: Partial<{ command: string; async: boolean }>) => {
    const next = { ...session, ...patch };
    onChange({ ...hook, handlers: buildSessionContextHandlers(next.command, next.async) });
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

      {mode === 'agency' ? <p style={hintStyle}>{uiText('projects.hook.agency.dispatch.help.a1c030', { behavior: behaviorLabel })}</p> : null}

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

      {mode === 'session-context' ? (
        <label style={{ display: 'grid', gap: 6 }}>
          <span style={labelStyle}>{uiText('projects.hook.command.a1b2ed')}</span>
          <input
            style={inputStyle}
            value={session.command}
            readOnly
            disabled={disabled}
          />
          <p style={hintStyle}>{uiText('projects.hook.session.context.help.a1c031')}</p>
        </label>
      ) : null}

      {mode === 'agency' ? (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--lk-fg-2)' }}>
          <input type="checkbox" checked={agency.async} onChange={(event) => updateAgencyAsync(event.target.checked)} disabled={disabled} />
          {uiText('projects.hook.run.async.a1b2f0')}
        </label>
      ) : null}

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
