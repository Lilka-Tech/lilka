import { useEffect, useId, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { Text } from '@/client/lilka/components/ui/text';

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
  const update = (key: string, value: string | boolean) => {
    const next = { ...values, [key]: value };
    setValues(next);
    onChange(next);
  };
  const data = discovery.data;
  return (
    <section
      aria-label={`Opções nativas de ${provider.name}`}
      style={{ display: 'grid', gap: 12, padding: 12, border: '1px solid var(--lk-border)', borderRadius: 8 }}
    >
      <div style={{ fontWeight: 600 }}>
        {uiText('ui.opcoes.nativas.373f0e')}
        {provider.name}
      </div>
      <Text as="p" size={12} tone="muted" style={{ margin: 0 }}>{uiText('ui.carregue.as.opcoes.expostas.pelo.acp.as.es.40850f')}</Text>
      <Button
        variant="default"
        size="sm"
        disabled={discovery.isPending}
        onClick={() =>
          discovery.mutate({ acpCommand: provider.command, acpArgs: JSON.stringify(provider.args ?? []), acpEnv: JSON.stringify(provider.envData ?? {}) })
        }
      >
        {discovery.isPending ? 'Carregando opções…' : 'Carregar opções do ACP'}
      </Button>
      {(discovery.isError || data?.ok === false) && (
        <InlineStatus tone="error">{discovery.error?.message ?? data?.error ?? 'Não foi possível consultar o ACP. Tente carregar novamente.'}</InlineStatus>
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
                  {uiText('ui.selecione.uma.opcao.175ef5')}
                </option>
                {option.options?.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.name}
                  </option>
                ))}
              </select>
            )}
            {option.description && <Text as="span" tone="muted">{option.description}</Text>}
          </label>
        ))}
      {data?.ok && data.modes && (
        <label htmlFor={`${prefix}-mode`} style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          <span>{uiText('ui.modo.acp.1f8390')}</span>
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
      {data?.ok && !data.configOptions.length && !data.modes && <InlineStatus>{uiText('ui.este.acp.nao.expoe.opcoes.de.configuracao.fe85f5')}</InlineStatus>}
    </section>
  );
}
