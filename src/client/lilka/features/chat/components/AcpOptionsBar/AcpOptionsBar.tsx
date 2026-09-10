import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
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

/** Deliberately return fixed copy: upstream errors can contain command arguments or secrets. */
export function acpFailureHint(error?: string | null): string {
  if (/auth|login|credential|unauthorized|401|403/i.test(error ?? '')) return uiText('chat.authenticate.the.acp.in.profile.and.reconnect.515270');
  if (/ENOENT|not found|não encontrado|no ACP provider|mapeamento|not configured/i.test(error ?? ''))
    return uiText('chat.configure.an.available.acp.in.profile.d3d377');
  if (/timeout|timed out|network|ECONN|closed|exited/i.test(error ?? '')) return uiText('chat.the.acp.connection.was.interrupted.try.reconnecting.1cad27');
  if (/protocol|handshake|initialize|json.?rpc/i.test(error ?? '')) return uiText('chat.the.acp.did.not.complete.the.connection.check.its.023e83');
  return uiText('chat.could.not.start.the.acp.session.try.reconnecting.c742c6');
}

/**
 * Chat surface for a ready ACP session. When ready, it exposes the ACP-native options
 * (model, effort/reasoning mode, and any other discovered config) inline and persists the
 * choice on the Lilka agent's `acpOptions`. On error it shows a fixed hint + reconnect.
 */
export function AcpOptionsBar({ agentId, projectId, acpProvider, discovery, warmStatus, onRefresh }: AcpOptionsBarProps) {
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
  const update = (key: string, value: string | boolean) => persist({ ...values, [key]: value });

  const configOptions = discovery?.ok ? (discovery.configOptions ?? []) : [];
  const modes = discovery?.ok ? discovery.modes : null;
  const showOptions = status === 'ready' && (configOptions.length > 0 || Boolean(modes));

  return (
    <div style={barStyle}>
      {!showOptions && (
        <span role="status" style={{ color: status === 'error' ? 'var(--lk-err)' : 'var(--lk-fg-3)' }}>
          {acpProvider.name} · {warmStatusLabel(status)}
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
              aria-label={uiText('components.acp.mode.4839f9')}
              title={uiText('components.acp.mode.4839f9')}
              style={optionSelectStyle}
              value={String(values.mode ?? modes.currentModeId)}
              onChange={(event) => update('mode', event.target.value)}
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

      {status === 'error' && <span role="alert">{acpFailureHint(discovery?.error)}</span>}
      {status === 'error' && projectId && (
        <Link to="/settings" style={{ color: 'var(--lk-accent)' }}>
          {uiText('chat.configure.acp.in.profile.62b636')}
        </Link>
      )}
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
