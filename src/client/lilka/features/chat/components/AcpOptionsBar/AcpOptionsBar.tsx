import { type CSSProperties, type ReactNode, type SelectHTMLAttributes } from 'react';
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
  gap: 5,
  flexWrap: 'wrap',
  fontSize: 10,
  minWidth: 0,
};

const selectStyle: CSSProperties = {
  ...inputStyle,
  width: 'auto',
  minHeight: 28,
  height: 28,
  appearance: 'none',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'transparent',
  fontSize: 11.5,
  fontWeight: 550,
  padding: '0 20px 0 6px',
  maxWidth: 140,
  cursor: 'pointer',
};

function MinimalSelect({ children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  return (
    <div style={{ position: 'relative', minWidth: 0, display: 'flex', alignItems: 'center' }}>
      <select {...props} style={selectStyle}>
        {children}
      </select>
      <Icon
        name="Chev"
        size="sm"
        style={{ position: 'absolute', right: 6, width: 10, height: 10, color: 'var(--lk-fg-3)', opacity: 0.6, pointerEvents: 'none' }}
      />
    </div>
  );
}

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
      <div style={barStyle} title={`${acpProvider.name} · ${warmStatusLabel(warmStatus)}`}>
        <Icon name="Refresh" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
        <span style={{ color: 'var(--lk-fg-3)' }}>{warmStatusLabel(warmStatus)}</span>
      </div>
    );
  }

  if (!discovery) {
    return (
      <div style={barStyle} title={acpProvider.name}>
        <span style={{ color: 'var(--lk-fg-3)' }}>Aguardando opções…</span>
      </div>
    );
  }

  if (!discovery.ok) {
    return (
      <div style={barStyle} title={`${acpProvider.name} · ${warmStatusLabel('error')}`}>
        <span style={{ color: 'var(--lk-err)' }}>{warmStatusLabel('error')}</span>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          leftIcon={<Icon name="Refresh" size="sm" />}
          aria-label="Reconectar sessão"
          title="Reconectar sessão"
          onClick={onRefresh}
          style={{ height: 28, width: 28, minHeight: 28, minWidth: 28, border: '1px solid var(--lk-border)', borderRadius: 6 }}
        />
      </div>
    );
  }

  return (
    <div style={barStyle} title={`${acpProvider.name} · ${warmStatusLabel(warmStatus)}`}>
      {discovery.modes && (
        <MinimalSelect
          aria-label="Modo da sessão"
          value={typeof options.mode === 'string' ? options.mode : (discovery.modes.currentModeId ?? '')}
          onChange={(e) => updateOption('mode', e.target.value)}
        >
          {discovery.modes.availableModes.map((mode) => (
            <option key={mode.id} value={mode.id}>
              {mode.name}
            </option>
          ))}
        </MinimalSelect>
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
          <MinimalSelect
            key={opt.id}
            aria-label={opt.name}
            value={typeof savedValue === 'string' ? savedValue : ((opt.currentValue as string) ?? '')}
            onChange={(e) => updateOption(opt.id, e.target.value)}
            title={opt.description ?? opt.name}
          >
            {(opt.options ?? []).map((v) => (
              <option key={v.value} value={v.value}>
                {v.name}
              </option>
            ))}
          </MinimalSelect>
        );
      })}
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        leftIcon={<Icon name="Refresh" size="sm" />}
        aria-label="Reconectar sessão"
        title="Reconectar sessão"
        onClick={onRefresh}
        style={{ height: 28, width: 28, minHeight: 28, minWidth: 28, border: '1px solid var(--lk-border)', borderRadius: 6 }}
      />
    </div>
  );
}
