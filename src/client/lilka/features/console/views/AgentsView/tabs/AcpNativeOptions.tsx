import { useEffect, useId, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

type Provider = { id: string; name: string; command: string; args?: string[]; envData?: Record<string, string> };
interface Props {
  provider: Provider;
  saved: Record<string, unknown> | null | undefined;
  onChange: (options: Record<string, unknown>) => void;
}
/** Native options are discovered explicitly and persisted on the Lilka agent. */
export function AcpNativeOptions({ provider, saved, onChange }: Props) {
  const prefix = useId();
  const discovery = trpc.acpRouter.discoverOptions.useMutation();
  const [values, setValues] = useState<Record<string, unknown>>(saved ?? {});
  useEffect(() => setValues(saved ?? {}), [saved]);
  const discover = discovery.mutate;
  // Auto-load the ACP's native options (model, effort/reasoning mode, etc.) so they surface
  // without a manual click whenever the backing provider changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only re-run when the provider command/args/env change.
  useEffect(() => {
    if (!provider.command) return;
    discover({ acpCommand: provider.command, acpArgs: JSON.stringify(provider.args ?? []), acpEnv: JSON.stringify(provider.envData ?? {}) });
  }, [discover, provider.command, JSON.stringify(provider.args ?? []), JSON.stringify(provider.envData ?? {})]);
  const update = (key: string, value: string | boolean) => {
    const next = { ...values, [key]: value };
    setValues(next);
    onChange(next);
  };
  const data = discovery.data;
  return (
    <section
      aria-label={uiText('console.native.options.for.04d702', { value0: provider.name })}
      style={{ display: 'grid', gap: 12, padding: 12, border: '1px solid var(--lk-border)', borderRadius: 8 }}
    >
      <div style={{ fontWeight: 600 }}>
        {uiText('console.native.options.4f0e1c')} {provider.name}
      </div>
      <p style={{ margin: 0, fontSize: 12, color: 'var(--lk-fg-3)' }}>{uiText('console.load.the.options.exposed.by.the.acp.choices.are.126ebd')}</p>
      <Button
        variant="default"
        size="sm"
        disabled={discovery.isPending}
        onClick={() =>
          discovery.mutate({ acpCommand: provider.command, acpArgs: JSON.stringify(provider.args ?? []), acpEnv: JSON.stringify(provider.envData ?? {}) })
        }
      >
        {discovery.isPending ? uiText('console.loading.options.2cbf85') : uiText('console.load.acp.options.871931')}
      </Button>
      {(discovery.isError || data?.ok === false) && (
        <InlineStatus tone="error">
          {discovery.error?.message ?? data?.error ?? uiText('console.could.not.query.the.acp.try.loading.again.d853ef')}
        </InlineStatus>
      )}
      {data?.ok &&
        data.configOptions.map((option) => (
          <label key={option.id} htmlFor={`${prefix}-${option.id}`} style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            <span>{option.name}</span>
            {option.type === 'boolean' ? (
              <input
                id={`${prefix}-${option.id}`}
                type="checkbox"
                checked={Boolean(values[option.id] ?? option.currentValue)}
                onChange={(event) => update(option.id, event.target.checked)}
              />
            ) : (
              <select
                id={`${prefix}-${option.id}`}
                style={inputStyle}
                value={String(values[option.id] ?? option.currentValue ?? '')}
                onChange={(event) => update(option.id, event.target.value)}
              >
                <option value="" disabled>
                  {uiText('console.select.an.option.8fd904')}
                </option>
                {option.options?.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.name}
                  </option>
                ))}
              </select>
            )}
            {option.description && <span style={{ color: 'var(--lk-fg-3)' }}>{option.description}</span>}
          </label>
        ))}
      {data?.ok && data.modes && (
        <label htmlFor={`${prefix}-mode`} style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          <span>{uiText('components.acp.mode.4839f9')}</span>
          <select
            id={`${prefix}-mode`}
            style={inputStyle}
            value={String(values.mode ?? data.modes.currentModeId)}
            onChange={(event) => update('mode', event.target.value)}
          >
            {data.modes.availableModes.map((mode) => (
              <option key={mode.id} value={mode.id}>
                {mode.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {data?.ok && !data.configOptions.length && !data.modes && (
        <InlineStatus>{uiText('console.this.acp.does.not.expose.configuration.options.68520f')}</InlineStatus>
      )}
    </section>
  );
}
