import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { AcpDiscoveryResultResponse } from '@/server/lilka/acps/inbound/dtos/acp-provider.dto';

export interface AcpOptionsBarProps {
  agentId: string;
  acpProvider: { id: string; name: string; command: string };
}

const barStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '6px 12px',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  flexWrap: 'wrap',
  fontSize: 11,
  minWidth: 0,
};

const labelStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.4,
  flexShrink: 0,
};

const selectStyle: CSSProperties = {
  ...inputStyle,
  minHeight: 26,
  fontSize: 11,
  padding: '2px 8px',
  maxWidth: 180,
};

/**
 * Renders discovered ACP options (mode/model selects, toggles) inline in the chat space,
 * above the composer. Options are discovered from the ACP provider's handshake and persisted
 * to the agent's `acpOptions` field.
 */
export function AcpOptionsBar({ agentId, acpProvider }: AcpOptionsBarProps) {
  const utils = trpc.useUtils();
  const [discovery, setDiscovery] = useState<AcpDiscoveryResultResponse | null>(null);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [options, setOptions] = useState<Record<string, unknown>>({});
  const discoveredForRef = useRef<string | null>(null);

  // Query the full provider to get args/envData
  const providerQuery = trpc.acpRouter.queryAcpProviderById.useQuery({ id: acpProvider.id });
  const fullProvider = providerQuery.data as
    | { id: string; name: string; command: string; args?: string[]; envData?: Record<string, string> | null }
    | undefined;

  // Auto-discover on mount / provider change
  useEffect(() => {
    if (!fullProvider) return;
    const key = `${agentId}:${fullProvider.id}`;
    if (discoveredForRef.current === key) return;
    discoveredForRef.current = key;

    setIsDiscovering(true);
    trpcClient.acpRouter.discoverOptions
      .mutate({
        acpCommand: fullProvider.command,
        acpArgs: fullProvider.args?.length ? JSON.stringify(fullProvider.args) : null,
        acpEnv: fullProvider.envData ? JSON.stringify(fullProvider.envData) : null,
      })
      .then((result) => {
        setDiscovery(result);
        setIsDiscovering(false);
      })
      .catch(() => {
        setIsDiscovering(false);
      });
  }, [agentId, fullProvider]);

  // Load current agent options
  const agentQuery = trpc.agentRouter.queryAgentById.useQuery({ id: agentId });
  useEffect(() => {
    if (agentQuery.data?.acpOptions) {
      setOptions(agentQuery.data.acpOptions as Record<string, unknown>);
    }
  }, [agentQuery.data?.acpOptions]);

  const updateOption = (fieldId: string, value: unknown) => {
    const next = { ...options, [fieldId]: value };
    setOptions(next);
    // Persist to agent
    trpcClient.agentRouter.updateAgent
      .mutate({ id: agentId, acpOptions: next })
      .then(() => void utils.agentRouter.queryAgentById.invalidate({ id: agentId }))
      .catch(() => {});
  };

  if (isDiscovering || !fullProvider) {
    return (
      <div style={barStyle}>
        <span style={labelStyle}>{acpProvider.name}</span>
        <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Carregando opções…</span>
      </div>
    );
  }

  if (!discovery) {
    return (
      <div style={barStyle}>
        <span style={labelStyle}>{acpProvider.name}</span>
        <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Aguardando descoberta de opções…</span>
      </div>
    );
  }

  if (!discovery.ok) {
    return (
      <div style={barStyle}>
        <span style={labelStyle}>{acpProvider.name}</span>
        <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Opções indisponíveis</span>
      </div>
    );
  }

  const hasOptions = discovery.configOptions.length > 0 || discovery.modes;
  if (!hasOptions) {
    return (
      <div style={barStyle}>
        <span style={labelStyle}>{acpProvider.name}</span>
      </div>
    );
  }

  return (
    <div style={barStyle}>
      <span style={labelStyle}>{acpProvider.name}</span>
      {discovery.modes && (
        <select
          aria-label="Modo da sessão"
          value={typeof options.mode === 'string' ? options.mode : (discovery.modes.currentModeId ?? '')}
          onChange={(e) => updateOption('mode', e.target.value)}
          style={selectStyle}
        >
          {discovery.modes.availableModes.map((mode) => (
            <option key={mode.id} value={mode.id}>
              {mode.name}
            </option>
          ))}
        </select>
      )}
      {discovery.configOptions.map((opt) => {
        const savedValue = options[opt.id];
        if (opt.type === 'boolean') {
          return (
            <Toggle
              key={opt.id}
              on={Boolean(savedValue ?? opt.currentValue)}
              onChange={(next) => updateOption(opt.id, next)}
              ariaLabel={opt.name}
              helpText={opt.description ?? undefined}
            />
          );
        }
        return (
          <select
            key={opt.id}
            aria-label={opt.name}
            value={typeof savedValue === 'string' ? savedValue : ((opt.currentValue as string) ?? '')}
            onChange={(e) => updateOption(opt.id, e.target.value)}
            style={selectStyle}
            title={opt.description ?? opt.name}
          >
            {(opt.options ?? []).map((v) => (
              <option key={v.value} value={v.value}>
                {v.name}
              </option>
            ))}
          </select>
        );
      })}
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        leftIcon={<Icon name="Refresh" size="sm" />}
        title="Redescobrir opções do ACP"
        onClick={() => {
          if (!fullProvider) return;
          discoveredForRef.current = null;
          setDiscovery(null);
          setIsDiscovering(true);
          trpcClient.acpRouter.discoverOptions
            .mutate({
              acpCommand: fullProvider.command,
              acpArgs: fullProvider.args?.length ? JSON.stringify(fullProvider.args) : null,
              acpEnv: fullProvider.envData ? JSON.stringify(fullProvider.envData) : null,
            })
            .then((result) => {
              setDiscovery(result);
              setIsDiscovering(false);
            })
            .catch(() => setIsDiscovering(false));
        }}
      />
    </div>
  );
}
