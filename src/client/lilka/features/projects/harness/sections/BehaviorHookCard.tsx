import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle, textareaStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { t as uiText } from '@/client/lilka/i18n';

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

type WorkflowStep = { id: string; name: string };

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 12,
  background: 'var(--lk-panel)',
  overflow: 'hidden',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 14,
  padding: '14px 16px',
  borderBottom: '1px solid var(--lk-border)',
};

const iconWrapStyle: CSSProperties = {
  width: 40,
  height: 40,
  borderRadius: 10,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  background: 'color-mix(in oklab, var(--lk-accent) 16%, var(--lk-bg-2))',
  border: '1px solid color-mix(in oklab, var(--lk-accent) 28%, var(--lk-border))',
  color: 'var(--lk-accent)',
};

const bodyStyle: CSSProperties = { display: 'grid', gap: 12, padding: 16 };

const badgeStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  padding: '2px 7px',
  borderRadius: 999,
  background: 'color-mix(in oklab, var(--lk-fg-3) 14%, transparent)',
  color: 'var(--lk-fg-3)',
};

const labelStyle: CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)' };

type BehaviorHookCardProps = {
  hook: BehaviorHookView;
  steps: WorkflowStep[];
  supportsMatcher: boolean;
  readOnly?: boolean;
  disabled?: boolean;
  onChange: (next: BehaviorHookView) => void;
  onDelete?: () => void;
};

export function BehaviorHookCard({ hook, steps, supportsMatcher, readOnly = false, disabled = false, onChange, onDelete }: BehaviorHookCardProps) {
  const handler = hook.handlers[0] ?? { type: 'agency', workflowMode: 'complex', prompt: '' };
  const updateHandler = (patch: Partial<BehaviorHookView['handlers'][number]>) => {
    onChange({ ...hook, handlers: [{ ...handler, ...patch }] });
  };

  return (
    <article style={cardStyle}>
      <header style={headerStyle}>
        <div style={iconWrapStyle} aria-hidden="true">
          <Icon name="Agents" size="sm" />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: 13, fontWeight: 700, color: 'var(--lk-fg)' }}>{hook.name}</h3>
            <span style={badgeStyle}>{hook.kind === 'native' ? uiText('projects.hook.native.a1b2e0') : uiText('projects.hook.custom.a1b2e1')}</span>
            <span style={badgeStyle}>{hook.event}</span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>{hook.description}</p>
        </div>
        {!readOnly ? (
          <Toggle
            on={hook.enabled}
            disabled={disabled}
            onChange={(enabled) => onChange({ ...hook, enabled })}
            label={uiText('projects.enabled.in.this.project.fed7de')}
            ariaLabel={uiText('projects.enabled.in.this.project.fed7de')}
          />
        ) : null}
      </header>
      {!readOnly ? (
        <div style={bodyStyle}>
          {supportsMatcher ? (
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={labelStyle}>{uiText('projects.hook.matcher.a1b2e2')}</span>
              <input
                style={inputStyle}
                value={hook.matcher ?? ''}
                placeholder="Bash|Write|Edit"
                onChange={(event) => onChange({ ...hook, matcher: event.target.value })}
                disabled={disabled}
              />
            </label>
          ) : null}
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={labelStyle}>{uiText('projects.hook.handler.type.a1b2e3')}</span>
            <select
              style={inputStyle}
              value={handler.type}
              onChange={(event) => updateHandler({ type: event.target.value as 'agency' | 'command' | 'mcp_tool' })}
              disabled={disabled}
            >
              <option value="agency">{uiText('projects.hook.handler.agency.a1b2e4')}</option>
              <option value="command">{uiText('projects.hook.handler.command.a1b2e5')}</option>
              <option value="mcp_tool">{uiText('projects.hook.handler.mcp.a1b2e6')}</option>
            </select>
          </label>
          {handler.type === 'agency' ? (
            <>
              <label style={{ display: 'grid', gap: 6 }}>
                <span style={labelStyle}>{uiText('projects.hook.workflow.mode.a1b2e7')}</span>
                <select
                  style={inputStyle}
                  value={handler.workflowMode ?? 'complex'}
                  onChange={(event) => updateHandler({ workflowMode: event.target.value as 'simple' | 'complex', stepIds: [] })}
                  disabled={disabled}
                >
                  <option value="complex">{uiText('projects.hook.workflow.complex.a1b2e8')}</option>
                  <option value="simple">{uiText('projects.hook.workflow.simple.a1b2e9')}</option>
                </select>
              </label>
              {handler.workflowMode === 'simple' ? (
                <label style={{ display: 'grid', gap: 6 }}>
                  <span style={labelStyle}>{uiText('projects.hook.workflow.steps.a1b2ea')}</span>
                  <select
                    multiple
                    style={{ ...textareaStyle, minHeight: 90 }}
                    value={handler.stepIds ?? []}
                    onChange={(event) =>
                      updateHandler({
                        stepIds: Array.from(event.target.selectedOptions).map((option) => option.value),
                      })
                    }
                    disabled={disabled}
                  >
                    {steps.map((step) => (
                      <option key={step.id} value={step.id}>
                        {step.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label style={{ display: 'grid', gap: 6 }}>
                <span style={labelStyle}>{uiText('projects.hook.prompt.a1b2eb')}</span>
                <textarea
                  style={{ ...textareaStyle, minHeight: 120, fontFamily: 'var(--lk-ff-mono)' }}
                  value={handler.prompt ?? ''}
                  placeholder={uiText('projects.hook.prompt.placeholder.a1b2ec')}
                  onChange={(event) => updateHandler({ prompt: event.target.value })}
                  disabled={disabled}
                />
              </label>
            </>
          ) : null}
          {handler.type === 'command' ? (
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={labelStyle}>{uiText('projects.hook.command.a1b2ed')}</span>
              <textarea
                style={{ ...textareaStyle, minHeight: 72, fontFamily: 'var(--lk-ff-mono)' }}
                value={handler.command ?? ''}
                onChange={(event) => updateHandler({ command: event.target.value })}
                disabled={disabled}
              />
            </label>
          ) : null}
          {handler.type === 'mcp_tool' ? (
            <>
              <label style={{ display: 'grid', gap: 6 }}>
                <span style={labelStyle}>{uiText('projects.hook.mcp.server.a1b2ee')}</span>
                <input style={inputStyle} value={handler.server ?? ''} onChange={(event) => updateHandler({ server: event.target.value })} disabled={disabled} />
              </label>
              <label style={{ display: 'grid', gap: 6 }}>
                <span style={labelStyle}>{uiText('projects.hook.mcp.tool.a1b2ef')}</span>
                <input style={inputStyle} value={handler.tool ?? ''} onChange={(event) => updateHandler({ tool: event.target.value })} disabled={disabled} />
              </label>
            </>
          ) : null}
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--lk-fg-2)' }}>
            <input type="checkbox" checked={Boolean(handler.async)} onChange={(event) => updateHandler({ async: event.target.checked })} disabled={disabled} />
            {uiText('projects.hook.run.async.a1b2f0')}
          </label>
          {hook.kind === 'custom' && onDelete ? (
            <button type="button" className="lk-btn lk-sm lk-ghost" onClick={onDelete} disabled={disabled}>
              {uiText('components.delete.ee4f5a')}
            </button>
          ) : null}
        </div>
      ) : (
        <div style={{ ...bodyStyle, fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{uiText('projects.hook.readonly.computer.history.a1b2f1')}</div>
      )}
    </article>
  );
}
