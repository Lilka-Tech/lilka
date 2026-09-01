import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

export function ExecutionRecoveryTab() {
  const utils = trpc.useUtils();
  const settings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const update = trpc.userSettingsRouter.updateUserSettings.useMutation({
    onSuccess: () => void utils.userSettingsRouter.queryUserSettings.invalidate(),
  });

  if (!settings.data) return <InlineStatus compact>{settings.isError ? 'Falha ao carregar preferências.' : 'Carregando preferências…'}</InlineStatus>;

  return (
    <section style={{ maxWidth: 760, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ padding: 16, border: '1px solid var(--lk-border)', borderRadius: 10, background: 'var(--lk-panel)' }}>
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <input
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
      <InlineStatus compact>A mudança vale para futuras recuperações e não interrompe execuções que estão ativas agora.</InlineStatus>
      {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
    </section>
  );
}
