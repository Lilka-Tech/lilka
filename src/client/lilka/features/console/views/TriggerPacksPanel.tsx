import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

export function TriggerPacksPanel({ projectId }: { projectId: string }) {
  const utils = trpc.useUtils();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const packsQuery = trpc.triggerRouter.listTriggerPacks.useQuery({ projectId: projectId || null });
  const officialQuery = trpc.triggerRouter.listOfficialTriggerPacks.useQuery({ projectId: projectId || null });

  const invalidate = () => {
    void utils.triggerRouter.listTriggerPacks.invalidate();
    void utils.triggerRouter.listOfficialTriggerPacks.invalidate();
    if (projectId) void utils.triggerRouter.queryTriggers.invalidate({ projectId });
  };

  const installPack = trpc.triggerRouter.installOfficialTriggerPack.useMutation({
    onSuccess: (pack) => {
      invalidate();
      setErrorMessage(null);
      setStatusMessage(uiText('triggers.packs.installed', { name: pack.name }));
    },
    onError: (err) => setErrorMessage(err.message),
  });

  const toggleTrigger = trpc.triggerRouter.togglePackTrigger.useMutation({
    onSuccess: () => {
      invalidate();
      setErrorMessage(null);
    },
    onError: (err) => setErrorMessage(err.message),
  });

  const deletePack = trpc.triggerRouter.deleteTriggerPack.useMutation({
    onSuccess: () => {
      invalidate();
      setErrorMessage(null);
      setStatusMessage(uiText('triggers.packs.deleted'));
    },
    onError: (err) => setErrorMessage(err.message),
  });

  const packs = packsQuery.data ?? [];
  const official = officialQuery.data ?? [];
  const uninstalledOfficial = official.filter((item) => (projectId ? !item.installedInProject : !item.installedInUser));

  return (
    <section
      aria-label={uiText('triggers.packs.title')}
      style={{
        border: '1px solid color-mix(in srgb, var(--lk-border) 72%, transparent)',
        borderRadius: 14,
        background: 'var(--lk-bg-2)',
        padding: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        marginBottom: 14,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Text as="div" size={13} weight={700}>
          {uiText('triggers.packs.title')}
        </Text>
        <Text as="div" size={11} tone="muted">
          {uiText('triggers.packs.subtitle')}
        </Text>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {uninstalledOfficial.map((item) => (
            <Button
              key={item.slug}
              size="sm"
              variant="ghost"
              disabled={installPack.isPending}
              onClick={() =>
                installPack.mutate({
                  packSlug: item.slug,
                  scope: projectId ? 'project' : 'user',
                  projectId: projectId || null,
                })
              }
            >
              {uiText('triggers.packs.installOfficial', { slug: item.slug })}
            </Button>
          ))}
        </div>
      </div>

      {errorMessage ? <InlineStatus tone="error">{errorMessage}</InlineStatus> : null}
      {statusMessage ? <InlineStatus tone="success">{statusMessage}</InlineStatus> : null}

      {packs.length === 0 ? (
        <Text as="div" size={12} tone="muted">
          {uiText('triggers.packs.empty')}
        </Text>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {packs.map((pack) => (
            <div
              key={`${pack.scope}:${pack.slug}`}
              style={{ border: '1px solid var(--lk-border)', borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Text as="span" size={12} weight={600}>
                  {pack.name}
                </Text>
                <Chip>{pack.scope}</Chip>
                {pack.overridesGlobal ? <Chip>{uiText('triggers.packs.overridesGlobal')}</Chip> : null}
                {pack.overriddenByProject ? <Chip>{uiText('triggers.packs.overriddenByProject')}</Chip> : null}
                <Button
                  size="sm"
                  variant="ghost"
                  style={{ marginLeft: 'auto' }}
                  disabled={deletePack.isPending}
                  onClick={() =>
                    deletePack.mutate({
                      scope: pack.scope,
                      projectId: pack.scope === 'project' ? projectId || null : null,
                      packSlug: pack.slug,
                    })
                  }
                >
                  {uiText('chat.delete.8e7c13')}
                </Button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {pack.triggers.map((trigger) => (
                  <div key={trigger.slug} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                    <Chip>{trigger.type}</Chip>
                    <span style={{ fontWeight: 500 }}>{trigger.name}</span>
                    {trigger.targetKind === 'eval' ? <Chip>eval: {trigger.evalAction ?? 'run_suite'}</Chip> : null}
                    <div style={{ marginLeft: 'auto' }}>
                      <Toggle
                        on={trigger.active}
                        disabled={toggleTrigger.isPending}
                        ariaLabel={trigger.name}
                        onChange={(active) =>
                          toggleTrigger.mutate({
                            scope: pack.scope,
                            projectId: pack.scope === 'project' ? projectId || null : null,
                            packSlug: pack.slug,
                            triggerSlug: trigger.slug,
                            active,
                          })
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
