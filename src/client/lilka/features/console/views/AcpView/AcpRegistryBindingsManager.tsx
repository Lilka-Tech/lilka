import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

export function AcpRegistryBindingsManager({ search = '' }: { search?: string }) {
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
      ? [
          {
            id: item.id,
            name: item.name,
            registryId: typeof item.registryId === 'string' ? item.registryId : null,
          },
        ]
      : [],
  );
  const entries = new Map<string, string>((registry.data?.agents ?? []).map((item) => [item.id, item.name]));
  for (const item of bindings.data ?? []) if (!entries.has(item.registryId)) entries.set(item.registryId, item.name ?? item.registryId);
  for (const item of localProviders) if (item.registryId) entries.set(item.registryId, item.name);
  const normalize = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase();
  const term = normalize(search.trim());
  const visibleEntries = [...entries].filter(([id, name]) => !term || normalize(`${id} ${name}`).includes(term));
  visibleEntries.sort(
    ([a], [b]) => Number(localProviders.some((item) => item.registryId === b)) - Number(localProviders.some((item) => item.registryId === a)),
  );
  return (
    <section style={{ display: 'grid', gap: 12 }} aria-label={uiText('console.profile.acp.mapping.ad7bca')}>
      <h3>{uiText('console.acps.for.this.profile.29795b')}</h3>
      <p>{uiText('console.choose.which.local.acp.executes.each.requested.backend.your.9c8168')}</p>
      {term ? <p role="status">{uiText('qa.acp.mapping.filtered')}</p> : null}
      {visibleEntries.length === 0 ? <InlineStatus>{uiText('code.no.results.44deb7')}</InlineStatus> : null}
      {visibleEntries.map(([id, name]) => (
        <label key={id} style={{ display: 'grid', gap: 6 }}>
          {name}
          <select
            className="lk-select lk-control-compact"
            aria-label={uiText('console.local.acp.for.a762fc', {
              value0: name,
            })}
            disabled={save.isPending}
            value={bindings.data?.find((item) => item.registryId === id)?.providerId ?? ''}
            onChange={(event) =>
              save.mutate({
                registryId: id,
                providerId: event.target.value || null,
              })
            }
          >
            <option value="">{uiText('console.use.the.requested.acp.when.installed.c13d85')}</option>
            {bindings.data
              ?.filter((item) => item.registryId === id && item.providerId && !localProviders.some((provider) => provider.id === item.providerId))
              .map((item) => (
                <option key={item.providerId} value={item.providerId ?? ''} disabled>
                  {uiText('components.acp.removed.choose.another.67be99')}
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
