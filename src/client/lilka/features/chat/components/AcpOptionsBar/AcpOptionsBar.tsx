import type { CSSProperties } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Text } from '@/client/lilka/components/ui/text';
import type { AcpWarmSessionStatus } from '@/client/lilka/hooks/useAcpWarmSession';
import { t as uiText } from '@/client/lilka/i18n';
import { trpcClient } from '@/client/lilka/service';
import type { AcpDiscoveryResultResponse } from '@/server/lilka/acps/inbound/dtos/acp-provider.dto';
import styles from './AcpOptionsBar.module.css';

export interface AcpOptionsBarProps {
  agentId: string;
  projectId?: string | null;
  /** Conversation whose ACP option selections are persisted independently (per chat). */
  conversationId?: string | null;
  acpProvider: { id: string; name: string; command: string };
  discovery: AcpDiscoveryResultResponse | null;
  warmStatus: AcpWarmSessionStatus;
  onRefresh: () => void;
  /** Live warm session to mutate config options against without re-warming. */
  warmSessionId?: string | null;
  /** Replaces the discovery in place after a live config-option change. */
  onDiscoveryUpdate?: (discovery: AcpDiscoveryResultResponse) => void;
  /** Optional custom persistence callback (e.g. local draft state before a conversation exists). */
  onPersistOptions?: (options: Record<string, unknown>) => void | Promise<void>;
}

const barStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  rowGap: 6,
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
  padding: '0 22px 0 8px',
  fontSize: 11,
  maxWidth: 220,
  width: 'auto',
  minWidth: 0,
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
};

function warmStatusLabel(status: AcpWarmSessionStatus): string {
  if (status === 'warming') return uiText('chat.warming.up.session.531ea7');
  if (status === 'ready') return uiText('chat.session.ready.a1ec82');
  if (status === 'busy') return uiText('chat.session.busy.e71554');
  if (status === 'unsupported') return uiText('chat.sessionControlsUnsupported');
  if (status === 'error') return uiText('chat.session.unavailable.d8ab16');
  return uiText('chat.waiting.for.session.70c416');
}

/**
 * Chat surface for a ready ACP session. When ready, it exposes the ACP-native options
 * (model, effort/reasoning mode, and any other discovered config) inline and persists the
 * choice on the Lilka agent's `acpOptions`. On error it shows a fixed hint + reconnect.
 */
export function AcpOptionsBar({
  agentId,
  conversationId,
  discovery,
  warmStatus,
  onRefresh,
  warmSessionId,
  onDiscoveryUpdate,
  onPersistOptions,
}: AcpOptionsBarProps) {
  const status = warmStatus === 'unsupported' ? 'unsupported' : warmStatus === 'warming' ? 'warming' : discovery?.ok === false ? 'error' : warmStatus;

  // Optimistic per-option overrides. A `<select>` bound only to the server's `currentValue` would
  // visually snap back to the old value while the async `session/set_config_option` round-trips,
  // making selections feel broken. We record the user's pending choice here so the control reflects
  // it immediately, then clear it once the refreshed discovery (authoritative) catches up.
  const [optionError, setOptionError] = useState<string | null>(null);
  const [unsavedOptions, setUnsavedOptions] = useState<Record<string, unknown> | null>(null);
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<Record<string, string | boolean>>({});
  const scopeKey = JSON.stringify([agentId, conversationId, warmSessionId]);
  const currentScope = useRef(scopeKey);
  const mounted = useRef(true);
  currentScope.current = scopeKey;
  useEffect(() => {
    currentScope.current = scopeKey;
    mounted.current = true;
    setPending({});
    setUnsavedOptions(null);
    setSaving(false);
    setOptionError(null);
    return () => {
      mounted.current = false;
    };
  }, [scopeKey]);
  const isCurrentScope = () => mounted.current && currentScope.current === scopeKey;

  // Persists the coherent selection PER CONVERSATION, so each chat keeps its own choices
  // independently of the agent defaults. Falls back to the agent only if no conversation is known.
  const persist = async (next: Record<string, unknown>) => {
    if (isCurrentScope()) {
      setSaving(true);
      setUnsavedOptions(next);
    }
    try {
      if (onPersistOptions) await onPersistOptions(next);
      else if (conversationId)
        await trpcClient.conversationRouter.updateConversation.mutate({
          id: conversationId,
          acpOptions: next,
        });
      else
        await trpcClient.agentRouter.updateAgent.mutate({
          id: agentId,
          acpOptions: next,
        });
      if (isCurrentScope()) {
        setUnsavedOptions(null);
        setOptionError(null);
      }
    } catch {
      if (isCurrentScope()) setOptionError(warmSessionId ? uiText('harness.implementation.ui.18') : uiText('harness.implementation.ui.19'));
    } finally {
      if (isCurrentScope()) {
        setSaving(false);
        setPending({});
      }
    }
  };

  // Builds the coherent option set advertised by the (fresh) discovery, so persisted options
  // never accumulate stale keys from previously selected models (e.g. keeping Claude's `effort`
  // after switching to Composer). Each key mirrors the server-confirmed `currentValue`.
  const coherentOptionsFrom = (result: {
    configOptions: AcpDiscoveryResultResponse['configOptions'];
    modes: AcpDiscoveryResultResponse['modes'];
  }): Record<string, unknown> => {
    const next: Record<string, unknown> = {};
    for (const option of result.configOptions ?? []) {
      if (option.currentValue !== null && option.currentValue !== undefined) next[option.id] = option.currentValue;
    }
    if (result.modes?.currentModeId) next.mode = result.modes.currentModeId;
    return next;
  };

  const resolveOptionLabel = (option: AcpDiscoveryResultResponse['configOptions'][number] | undefined, value: string | boolean): string => {
    if (!option) return String(value);
    if (option.type === 'boolean') return option.name;
    const match = option.options?.find((item) => item.value === value);
    return match?.name ?? String(value);
  };

  const appendTransition = (kind: 'model-change' | 'acp-mode-change', from: string, to: string) => {
    if (!conversationId || onPersistOptions || from === to) return;
    void trpcClient.conversationRouter.updateConversation.mutate({ id: conversationId, appendTransition: { kind, from, to } }).catch(() => {});
  };

  const update = (key: string, value: string | boolean, kind: 'config' | 'mode' = 'config') => {
    if (optionsDisabled) return;
    setOptionError(null);
    const previousValue = kind === 'mode' ? modes?.currentModeId : configOptions.find((option) => option.id === key)?.currentValue;
    const previousLabel =
      kind === 'mode'
        ? (modes?.availableModes.find((mode) => mode.id === previousValue)?.name ?? String(previousValue ?? ''))
        : resolveOptionLabel(
            configOptions.find((option) => option.id === key),
            previousValue ?? '',
          );
    const nextLabel =
      kind === 'mode'
        ? (modes?.availableModes.find((mode) => mode.id === value)?.name ?? String(value))
        : resolveOptionLabel(
            configOptions.find((option) => option.id === key),
            value,
          );

    // Reflect the choice immediately (optimistic), so the control does not snap back mid-request.
    setPending((prev) => ({ ...prev, [key]: value }));

    if (!warmSessionId) {
      // No live session to reconcile against — persist the raw choice so a future warm session adopts it.
      void persist({ ...currentOptions, [key]: value });
      if (kind === 'mode') appendTransition('acp-mode-change', previousLabel, nextLabel);
      else if (
        key === 'model' ||
        configOptions
          .find((option) => option.id === key)
          ?.name.toLowerCase()
          .includes('model')
      ) {
        appendTransition('model-change', previousLabel, nextLabel);
      }
      return;
    }
    // Apply on the *live* session. The ACP returns the COMPLETE, updated option set for the new
    // selection (model-dependent params included), which we push to the UI and persist as the
    // coherent set — so switching models correctly swaps effort/context/thinking/etc.
    void trpcClient.acpRouter.setWarmSessionConfigOption
      .mutate({ warmSessionId, optionId: key, value, kind })
      .then(async (result) => {
        if (!isCurrentScope()) return;
        if (!result.ok) throw new Error(result.error || 'Não foi possível aplicar a opção ACP.');
        const discoveryUpdate = {
          ok: result.ok,
          error: result.error ?? null,
          agentCapabilities: null,
          configOptions: result.configOptions,
          modes: result.modes,
          availableCommands: result.availableCommands,
        };
        onDiscoveryUpdate?.(discoveryUpdate);
        await persist(coherentOptionsFrom(discoveryUpdate));
        if (kind === 'mode') appendTransition('acp-mode-change', previousLabel, nextLabel);
        else if (
          key === 'model' ||
          configOptions
            .find((option) => option.id === key)
            ?.name.toLowerCase()
            .includes('model')
        ) {
          appendTransition('model-change', previousLabel, nextLabel);
        }
        // The refreshed discovery is now authoritative; drop all optimistic overrides.
        setPending({});
      })
      .catch((error: unknown) => {
        if (!isCurrentScope()) return;
        setOptionError(error instanceof Error ? error.message : 'Não foi possível aplicar a opção ACP.');
        // The change was rejected (e.g. session busy) — revert the optimistic override.
        setPending((prev) => {
          const { [key]: _dropped, ...rest } = prev;
          return rest;
        });
      });
  };

  const displayValue = (option: AcpDiscoveryResultResponse['configOptions'][number]): string | boolean =>
    option.id in pending ? pending[option.id] : (option.currentValue ?? '');

  const configOptions = discovery?.ok ? (discovery.configOptions ?? []) : [];
  const modes = discovery?.ok ? discovery.modes : null;
  const showOptions = (status === 'ready' || status === 'busy') && (configOptions.length > 0 || Boolean(modes));
  const optionsDisabled = saving || Boolean(unsavedOptions) || status === 'busy' || (Object.keys(pending).length > 0 && Boolean(warmSessionId));
  // Coherent snapshot of the currently applied options, used only for the no-warm-session fallback persist.
  const currentOptions = coherentOptionsFrom({ configOptions, modes });

  return (
    <div style={barStyle}>
      {saving && <span role="status">{uiText('harness.implementation.ui.17')}</span>}
      {unsavedOptions && !saving && (
        <button type="button" onClick={() => void persist(unsavedOptions)}>
          {uiText('harness.implementation.ui.16')}
        </button>
      )}
      {optionError && (
        <Text role="alert" as="span" tone="err">
          {optionError}
        </Text>
      )}
      {status === 'warming' && !showOptions && (
        <span role="status" className={styles.warmingStatus}>
          <Icon name="Loader" size="sm" className={styles.spinner} aria-hidden="true" />
          <span>{warmStatusLabel('warming')}</span>
        </span>
      )}
      {(status === 'error' || status === 'unsupported') && (
        <span
          role="status"
          title={status === 'error' ? (discovery?.error ?? undefined) : undefined}
          style={{ color: status === 'error' ? 'var(--lk-err)' : 'var(--lk-fg-3)' }}
        >
          {warmStatusLabel(status)}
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
                  checked={Boolean(displayValue(option))}
                  disabled={optionsDisabled}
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
                value={String(displayValue(option) ?? '')}
                disabled={optionsDisabled}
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
              value={String((typeof pending.mode === 'string' ? pending.mode : undefined) ?? modes.currentModeId ?? '')}
              disabled={optionsDisabled}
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

      {status === 'idle' && (
        <Button variant="ghost" size="sm" leftIcon={<Icon name="Refresh" size="sm" />} onClick={onRefresh}>
          {uiText('chat.acp.loadOptions')}
        </Button>
      )}

      {status === 'error' && (
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          leftIcon={<Icon name="Refresh" size="sm" />}
          aria-label={uiText('chat.reconnect.session.a57347')}
          title={discovery?.error ? `${uiText('chat.reconnect.session.a57347')}: ${discovery.error}` : uiText('chat.reconnect.session.a57347')}
          onClick={onRefresh}
          className={styles.iconButtonSize}
        />
      )}
    </div>
  );
}
