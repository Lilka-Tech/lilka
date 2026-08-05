import { type CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import type { AcpWarmSessionStatus } from '@/client/lilka/hooks/useAcpWarmSession';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { AcpDiscoveryResultResponse } from '@/server/lilka/acps/inbound/dtos/acp-provider.dto';

export interface AcpOptionsBarProps {
  agentId: string;
  acpProvider: { id: string; name: string; command: string };
  discovery: AcpDiscoveryResultResponse | null;
  warmStatus: AcpWarmSessionStatus;
  onRefresh: () => void;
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

function warmStatusLabel(status: AcpWarmSessionStatus): string {
  if (status === 'warming') return 'Aquecendo sessão…';
  if (status === 'ready') return 'Sessão pronta';
  if (status === 'busy') return 'Gerando resposta…';
  if (status === 'error') return 'Sessão indisponível';
  return 'Aguardando sessão…';
}

/**
 * Renders discovered ACP options inline in the chat composer.
 * Options come from the unified warm session handshake (not ephemeral discover).
 */
export function AcpOptionsBar({ agentId, acpProvider, discovery, warmStatus, onRefresh }: AcpOptionsBarProps) {
  const utils = trpc.useUtils();
  const agentQuery = trpc.agentRouter.queryAgentById.useQuery({ id: agentId });
  const options = (agentQuery.data?.acpOptions ?? {}) as Record<string, unknown>;

  const updateOption = (fieldId: string, value: unknown) => {
    const next = { ...options, [fieldId]: value };
    trpcClient.agentRouter.updateAgent
      .mutate({ id: agentId, acpOptions: next })
      .then(() => void utils.agentRouter.queryAgentById.invalidate({ id: agentId }))
      .catch(() => {});
  };

  if (warmStatus === 'warming' || warmStatus === 'idle') {
    return (
      <div style={barStyle}>
        <span style={labelStyle}>{acpProvider.name}</span>
        <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{warmStatusLabel(warmStatus)}</span>
      </div>
    );
  }

  if (!discovery) {
    return (
      <div style={barStyle}>
        <span style={labelStyle}>{acpProvider.name}</span>
        <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Aguardando opções…</span>
      </div>
    );
  }

  if (!discovery.ok) {
    return (
      <div style={barStyle}>
        <span style={labelStyle}>{acpProvider.name}</span>
        <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{warmStatusLabel('error')}</span>
        <Button variant="ghost" size="sm" onClick={onRefresh}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  const hasOptions = discovery.configOptions.length > 0 || discovery.modes;

  return (
    <div style={barStyle}>
      <span style={labelStyle}>{acpProvider.name}</span>
      <span style={{ fontSize: 10, color: 'var(--lk-fg-3)' }}>{warmStatusLabel(warmStatus)}</span>
      {!hasOptions && null}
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
      <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="Refresh" size="sm" />} title="Reconectar sessão ACP" onClick={onRefresh} />
    </div>
  );
}
