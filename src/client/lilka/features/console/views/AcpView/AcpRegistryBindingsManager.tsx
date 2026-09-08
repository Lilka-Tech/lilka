import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

export function AcpRegistryBindingsManager() {
  const utils = trpc.useUtils();
  const bindings = trpc.acpRouter.queryRegistryBindings.useQuery();
  const providers = trpc.acpRouter.queryAcpProviders.useQuery();
  const registry = trpc.acpRouter.queryAcpRegistry.useQuery();
  const save = trpc.acpRouter.setRegistryBinding.useMutation({
    onSuccess: async () => {
      await utils.invalidate();
    },
  });
  const localProviders = (providers.data ?? []).flatMap((item) =>
    typeof item.id === 'string' && typeof item.name === 'string'
      ? [{ id: item.id, name: item.name, registryId: typeof item.registryId === 'string' ? item.registryId : null }]
      : [],
  );
  const entries = new Map<string, string>((registry.data?.agents ?? []).map((item) => [item.id, item.name]));
  for (const item of bindings.data ?? []) if (!entries.has(item.registryId)) entries.set(item.registryId, item.name ?? item.registryId);
  for (const item of localProviders) if (item.registryId) entries.set(item.registryId, item.name);
  return (
    <section style={{ display: 'grid', gap: 12 }} aria-label="Mapeamento ACP do perfil">
      <h3>ACPs deste perfil</h3>
      <p>Escolha qual ACP local executa cada backend solicitado. A escolha vale para todos os projetos; os agentes conservam suas instruções e ferramentas.</p>
      {[...entries].map(([id, name]) => (
        <label key={id} style={{ display: 'grid', gap: 6 }}>
          {name}
          <select
            aria-label={`ACP local para ${name}`}
            style={inputStyle}
            disabled={save.isPending}
            value={bindings.data?.find((item) => item.registryId === id)?.providerId ?? ''}
            onChange={(event) => save.mutate({ registryId: id, providerId: event.target.value || null })}
          >
            <option value="">Usar o próprio ACP quando instalado</option>
            {bindings.data
              ?.filter((item) => item.registryId === id && item.providerId && !localProviders.some((provider) => provider.id === item.providerId))
              .map((item) => (
                <option key={item.providerId} value={item.providerId ?? ''} disabled>
                  ACP removido — escolha outro
                </option>
              ))}
            {localProviders.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.name}
              </option>
            ))}
          </select>
        </label>
      ))}
      {bindings.error || providers.error || registry.error || save.error ? (
        <InlineStatus tone="error" role="alert">
          {bindings.error?.message ?? providers.error?.message ?? registry.error?.message ?? save.error?.message}
        </InlineStatus>
      ) : null}
    </section>
  );
}
