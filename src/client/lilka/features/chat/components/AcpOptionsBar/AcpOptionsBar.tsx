import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import type { AcpWarmSessionStatus } from '@/client/lilka/hooks/useAcpWarmSession';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { AcpDiscoveryResultResponse } from '@/server/lilka/acps/inbound/dtos/acp-provider.dto';

export interface AcpOptionsBarProps {
  agentId: string;
  projectId?: string | null;
  acpProvider: { id: string; name: string; command: string };
  discovery: AcpDiscoveryResultResponse | null;
  warmStatus: AcpWarmSessionStatus;
  onRefresh: () => void;
  /** Live warm session to mutate config options against without re-warming. */
  warmSessionId?: string | null;
  /** Replaces the discovery in place after a live config-option change. */
  onDiscoveryUpdate?: (discovery: AcpDiscoveryResultResponse) => void;
}

const barStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
  fontSize: 11,
  minWidth: 0,
};

const optionLabelStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  minWidth: 0,
};

const optionSelectStyle: CSSProperties = {
  ...inputStyle,
  height: 26,
  minHeight: 26,
  padding: '0 6px',
  fontSize: 11,
  maxWidth: 180,
  width: 'auto',
};

function warmStatusLabel(status: AcpWarmSessionStatus): string {
  if (status === 'warming') return uiText('chat.warming.up.session.531ea7');
  if (status === 'ready') return uiText('chat.session.ready.a1ec82');
  if (status === 'busy') return uiText('chat.session.busy.e71554');
  if (status === 'error') return uiText('chat.session.unavailable.d8ab16');
  return uiText('chat.waiting.for.session.70c416');
}

/**
 * Chat surface for a ready ACP session. When ready, it exposes the ACP-native options
 * (model, effort/reasoning mode, and any other discovered config) inline and persists the
 * choice on the Lilka agent's `acpOptions`. On error it shows a fixed hint + reconnect.
 */
export function AcpOptionsBar({ agentId, acpProvider, discovery, warmStatus, onRefresh, warmSessionId, onDiscoveryUpdate }: AcpOptionsBarProps) {
  const status = warmStatus === 'warming' ? 'warming' : discovery?.ok === false ? 'error' : warmStatus;
  const utils = trpc.useUtils();
  const agentQuery = trpc.agentRouter.queryAgentById.useQuery({ id: agentId }, { enabled: Boolean(agentId) });
  const savedOptions = (agentQuery.data?.acpOptions ?? {}) as Record<string, unknown>;
  const savedKey = JSON.stringify(savedOptions);
  const [values, setValues] = useState<Record<string, unknown>>(savedOptions);
  // Track the last SERVER snapshot we adopted. We only re-seed local values when the server
  // data itself changes — never after a local edit — so the user's choice is not overwritten
  // by a stale query result before the mutation + invalidation round-trips.
  const [lastServerKey, setLastServerKey] = useState(savedKey);
  if (savedKey !== lastServerKey) {
    setLastServerKey(savedKey);
    setValues(savedOptions);
  }

  const persist = (next: Record<string, unknown>) => {
    setValues(next);
    void trpcClient.agentRouter.updateAgent
      .mutate({ id: agentId, acpOptions: next })
      .then(() => {
        void utils.agentRouter.queryAgentById.invalidate({ id: agentId });
      })
      .catch(() => {});
  };

  const update = (key: string, value: string | boolean, kind: 'config' | 'mode' = 'config') => {
    // Persist the choice on the agent so future warm sessions start with it.
    persist({ ...values, [key]: value });
    // Apply it to the *live* session so model-dependent options (reasoning, context window, …)
    // reload in place — per the ACP spec, session/set_config_option returns the complete,
    // updated option set. This avoids tearing down and re-warming the session (no loader flicker).
    if (!warmSessionId) return;
    void trpcClient.acpRouter.setWarmSessionConfigOption
      .mutate({ warmSessionId, optionId: key, value, kind })
      .then((result) => {
        onDiscoveryUpdate?.({
          ok: result.ok,
          error: result.error ?? null,
          agentCapabilities: null,
          configOptions: result.configOptions,
          modes: result.modes,
          availableCommands: result.availableCommands,
        });
      })
      .catch(() => {});
  };

  const configOptions = discovery?.ok ? (discovery.configOptions ?? []) : [];
  const modes = discovery?.ok ? discovery.modes : null;
  const showOptions = status === 'ready' && (configOptions.length > 0 || Boolean(modes));

  return (
    <div style={barStyle}>
      {!showOptions && (
        <span role="status" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: status === 'error' ? 'var(--lk-err)' : 'var(--lk-fg-3)' }}>
          {acpProvider.name} ·{' '}
          {status === 'warming' ? (
            <span
              className="lk-acp-warming-dots"
              role="img"
              aria-label={uiText('chat.warming.up.session.531ea7')}
              title={uiText('chat.warming.up.session.531ea7')}
            >
              <span />
              <span />
              <span />
            </span>
          ) : (
            warmStatusLabel(status)
          )}
        </span>
      )}

      {showOptions ? (
        <>
          {configOptions.map((option) =>
            option.type === 'boolean' ? (
              <label key={option.id} style={optionLabelStyle}>
                <input
                  type="checkbox"
                  aria-label={option.name}
                  checked={Boolean(values[option.id] ?? option.currentValue)}
                  onChange={(event) => update(option.id, event.target.checked)}
                />
                {option.name}
              </label>
            ) : (
              <select
                className="lk-select lk-control-compact"
                key={option.id}
                aria-label={option.name}
                title={option.name}
                style={optionSelectStyle}
                value={String(values[option.id] ?? option.currentValue ?? '')}
                onChange={(event) => update(option.id, event.target.value)}
              >
                {option.options?.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.name}
                  </option>
                ))}
              </select>
            ),
          )}
          {modes && (
            <select
              className="lk-select lk-control-compact"
              aria-label={uiText('components.acp.mode.4839f9')}
              title={uiText('components.acp.mode.4839f9')}
              style={optionSelectStyle}
              value={String(values.mode ?? modes.currentModeId)}
              onChange={(event) => update('mode', event.target.value, 'mode')}
            >
              {modes.availableModes.map((mode) => (
                <option key={mode.id} value={mode.id}>
                  {mode.name}
                </option>
              ))}
            </select>
          )}
        </>
      ) : null}

      {status === 'error' && (
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          leftIcon={<Icon name="Refresh" size="sm" />}
          aria-label={uiText('chat.reconnect.session.a57347')}
          title={uiText('chat.reconnect.session.a57347')}
          onClick={onRefresh}
          style={{ height: 28, width: 28, minHeight: 28, minWidth: 28 }}
        />
      )}
    </div>
  );
}
