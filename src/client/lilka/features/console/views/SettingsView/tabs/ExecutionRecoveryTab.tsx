import { useEffect, useState } from 'react';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

export function ExecutionRecoveryTab({ includeUserContextLimit = false }: { includeUserContextLimit?: boolean } = {}) {
  const utils = trpc.useUtils();
  const settings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const update = trpc.userSettingsRouter.updateUserSettings.useMutation({
    onSuccess: () => void utils.userSettingsRouter.queryUserSettings.invalidate(),
  });
  const [capText, setCapText] = useState('150000');

  useEffect(() => {
    if (settings.data?.contextWindowCapTokens) setCapText(String(settings.data.contextWindowCapTokens));
  }, [settings.data?.contextWindowCapTokens]);

  if (!settings.data) return <InlineStatus compact>{settings.isError ? 'Falha ao carregar preferências.' : 'Carregando preferências…'}</InlineStatus>;

  return (
    <section style={{ maxWidth: 760, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ padding: 16, border: '1px solid var(--lk-border)', borderRadius: 10, background: 'var(--lk-panel)' }}>
        <label className="lk-checkbox-label" style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <input
            className="lk-checkbox"
            type="checkbox"
            checked={settings.data.resumeInterruptedTasks}
            disabled={update.isPending}
            onChange={(event) => update.mutate({ id: settings.data.id, resumeInterruptedTasks: event.target.checked })}
          />
          <span>
            <strong style={{ display: 'block' }}>Retomar tasks automaticamente após reiniciar</strong>
            <span style={{ display: 'block', marginTop: 5, color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.5 }}>
              A retomada pode voltar a chamar modelos e ferramentas. Quando desativada, tasks interrompidas são marcadas como falha e podem ser reexecutadas
              manualmente.
            </span>
          </span>
        </label>
      </div>
      {includeUserContextLimit ? (
        <div style={{ padding: 16, border: '1px solid var(--lk-border)', borderRadius: 10, background: 'var(--lk-panel)', display: 'grid', gap: 12 }}>
          <label className="lk-checkbox-label" style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <input
              className="lk-checkbox"
              type="checkbox"
              checked={settings.data.contextWindowCapTokens !== null}
              disabled={update.isPending}
              onChange={(event) =>
                update.mutate({
                  id: settings.data.id,
                  contextWindowCapTokens: event.target.checked ? Math.max(1, Number.parseInt(capText, 10) || 150_000) : null,
                })
              }
            />
            <span>
              <strong style={{ display: 'block' }}>Limitar globalmente a janela de contexto</strong>
              <span style={{ display: 'block', marginTop: 5, color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.5 }}>
                Usa o menor valor entre este teto e a janela informada pelo modelo ou ACP. Desativado por padrão.
              </span>
            </span>
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <input
              aria-label="Teto global de contexto em tokens"
              type="number"
              min={1}
              step={1000}
              value={capText}
              disabled={settings.data.contextWindowCapTokens === null || update.isPending}
              onChange={(event) => setCapText(event.target.value)}
              onBlur={() => {
                const value = Number.parseInt(capText, 10);
                if (settings.data.contextWindowCapTokens !== null && Number.isInteger(value) && value > 0 && value !== settings.data.contextWindowCapTokens) {
                  update.mutate({ id: settings.data.id, contextWindowCapTokens: value });
                }
              }}
              style={{
                width: 180,
                minHeight: 36,
                border: '1px solid var(--lk-border)',
                borderRadius: 6,
                background: 'var(--lk-bg-2)',
                color: 'var(--lk-fg)',
                padding: '0 10px',
              }}
            />
            <button
              type="button"
              className="lk-btn lk-ghost lk-sm"
              disabled={settings.data.contextWindowCapTokens === null || update.isPending}
              onClick={() => {
                setCapText('150000');
                update.mutate({ id: settings.data.id, contextWindowCapTokens: 150_000 });
              }}
            >
              Usar 150.000
            </button>
            <span style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>tokens</span>
          </div>
        </div>
      ) : null}
      <InlineStatus compact>A mudança vale para novas gerações e não interrompe execuções que estão ativas agora.</InlineStatus>
      {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
    </section>
  );
}
