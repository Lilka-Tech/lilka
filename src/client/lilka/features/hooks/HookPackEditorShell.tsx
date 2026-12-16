import { Fragment, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { MonacoCodeEditor } from '@/client/lilka/features/code/components/molecules/MonacoCodeEditor';
import { registerMonacoDotAgentsTypings } from '@/client/lilka/features/code/utils/monacoDotAgentsTypes';
import { ResourceEditorShell } from '@/client/lilka/features/workshop/ResourceEditorShell';
import { HOOK_PACK_SECTIONS } from '@/client/lilka/features/workshop/workshop.types';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { DotAgentsHookEventName, DotAgentsHookModelsConfig } from '@/shared/dotagents-sdk';
import { HookModelsSelectorPanel } from './HookModelsSelectorPanel';
import { eventsByFamily, HOOK_EVENTS } from './hook-moments';

export function encodeHookPackId(scope: 'user' | 'project', slug: string): string {
  return `${scope}:${slug}`;
}

export function parseHookPackId(value: string | null | undefined): { scope: 'user' | 'project'; slug: string } | null {
  if (!value) return null;
  const colon = value.indexOf(':');
  if (colon <= 0) return null;
  const scope = value.slice(0, colon);
  const slug = value.slice(colon + 1);
  if ((scope !== 'user' && scope !== 'project') || !slug) return null;
  return { scope, slug };
}

function buildHookTemplate(slug: string, event: DotAgentsHookEventName): string {
  return `import { defineHook } from '@dotagents/sdk';

export default defineHook({
  name: ${JSON.stringify(slug)},
  description: 'Ação personalizada para ${event}',
  event: ${JSON.stringify(event)},
  enabled: true,
  async run(event, ctx) {
    // ctx.model é sempre obrigatório; ctx.supportModel e ctx.decisions são opcionais
    ctx.log.debug('Running ${slug}', { actor: ctx.actor.kind, event: event.event });
  },
});
`;
}

interface HookPackEditorShellProps {
  packId: string;
  section: string;
  onSectionChange: (section: string) => void;
  onSelectPack: (packId: string | null) => void;
  projectId: string;
  toast: {
    showSuccess: (msg: string) => void;
    showInfo: (msg: string) => void;
    showError: (msg: string) => void;
  };
}

export function HookPackEditorShell({ packId, section, onSectionChange, onSelectPack, projectId, toast }: HookPackEditorShellProps) {
  const utils = trpc.useUtils();
  const parsed = parseHookPackId(packId);
  const packsQuery = trpc.hookConfigurationRouter.listDotAgentsHookPacks.useQuery({ projectId: projectId || null }, { staleTime: 10_000 });
  const sdkTypesQuery = trpc.toolRouter.getDotAgentsSdkTypes.useQuery(undefined, { staleTime: 60_000 });

  const allPacks = packsQuery.data?.packs ?? [];
  const pack = useMemo(() => {
    if (!parsed) return allPacks.find((item) => item.slug === packId) ?? null;
    return allPacks.find((item) => item.scope === parsed.scope && item.slug === parsed.slug) ?? null;
  }, [allPacks, packId, parsed]);

  useEffect(() => {
    if (!sdkTypesQuery.data) return;
    const globalHookPacks = allPacks
      .filter((entry) => entry.scope === 'user')
      .map((entry) => ({
        alias: `@agents/hooks/${entry.slug}`,
        slug: entry.slug,
      }));
    registerMonacoDotAgentsTypings({
      files: sdkTypesQuery.data.files,
      globalTools: sdkTypesQuery.data.globalTools,
      globalHookPacks,
    });
  }, [allPacks, sdkTypesQuery.data]);

  const [manifestSource, setManifestSource] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<DotAgentsHookEventName | null>(null);
  const [selectedHookSlug, setSelectedHookSlug] = useState<string | null>(null);
  const [hookSource, setHookSource] = useState('');
  const [confirmDeletePack, setConfirmDeletePack] = useState(false);
  const [pendingDeleteHook, setPendingDeleteHook] = useState<string | null>(null);

  const hooksByEvent = useMemo(() => {
    const grouped = new Map<DotAgentsHookEventName, NonNullable<typeof pack>['hooks']>();
    for (const hook of pack?.hooks ?? []) {
      const eventName = hook.event as DotAgentsHookEventName;
      const list = grouped.get(eventName) ?? [];
      list.push(hook);
      grouped.set(eventName, list);
    }
    return grouped;
  }, [pack?.hooks]);

  const eventFamilies = useMemo(() => eventsByFamily(), []);

  const packKey = pack ? `${pack.scope}:${pack.slug}:${pack.source}` : '';
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset drafts only when selected pack identity or persisted source changes
  useEffect(() => {
    if (!pack) return;
    setManifestSource(pack.source);
    setSelectedEvent(null);
    setSelectedHookSlug(null);
    setHookSource('');
    setConfirmDeletePack(false);
    setPendingDeleteHook(null);
  }, [packKey]);

  const selectedEventHooks = useMemo(() => (selectedEvent ? (hooksByEvent.get(selectedEvent) ?? []) : []), [hooksByEvent, selectedEvent]);

  const activeHook = useMemo(() => {
    if (!selectedEvent) return null;
    if (selectedHookSlug) {
      const exact = selectedEventHooks.find((item) => item.slug === selectedHookSlug);
      if (exact) return exact;
    }
    return selectedEventHooks[0] ?? null;
  }, [selectedEvent, selectedEventHooks, selectedHookSlug]);

  const activeEditorKey = selectedEvent
    ? activeHook
      ? `hook:${activeHook.scope}:${activeHook.ref}:${activeHook.source}`
      : `template:${pack?.slug ?? ''}:${selectedEvent}`
    : '';

  // biome-ignore lint/correctness/useExhaustiveDependencies: sync hook draft when selected event or persisted hook source changes
  useEffect(() => {
    if (!selectedEvent) {
      setHookSource('');
      return;
    }
    if (activeHook) {
      setHookSource(activeHook.source);
      return;
    }
    setHookSource(buildHookTemplate(selectedEvent, selectedEvent));
  }, [activeEditorKey]);

  const invalidatePacks = () => {
    void utils.hookConfigurationRouter.listDotAgentsHookPacks.invalidate();
    void utils.hookConfigurationRouter.listDotAgentsTsHooks.invalidate();
  };

  const savePackSource = trpc.hookConfigurationRouter.saveDotAgentsHookPackSource.useMutation({
    onSuccess: () => {
      invalidatePacks();
      toast.showSuccess(`Configuração do pacote "${pack?.slug ?? ''}" salva em index.ts.`);
    },
    onError: (err) => toast.showError(err.message),
  });

  const savePackHook = trpc.hookConfigurationRouter.saveDotAgentsPackHook.useMutation({
    onSuccess: (saved) => {
      invalidatePacks();
      setSelectedHookSlug(saved.slug);
      toast.showSuccess(`Hook "${saved.slug}.ts" salvo no pacote.`);
    },
    onError: (err) => toast.showError(err.message),
  });

  const setPackHookEnabled = trpc.hookConfigurationRouter.setDotAgentsPackHookEnabled.useMutation({
    onSuccess: (saved) => {
      invalidatePacks();
      const isEnabled = saved.definition.enabled !== false;
      toast.showSuccess(`Hook "${saved.slug}" ${isEnabled ? 'ativado' : 'desativado'}.`);
    },
    onError: (err) => toast.showError(err.message),
  });

  const deletePackHook = trpc.hookConfigurationRouter.deleteDotAgentsPackHook.useMutation({
    onSuccess: (_ok, variables) => {
      invalidatePacks();
      setPendingDeleteHook(null);
      if (selectedHookSlug === variables.slug) setSelectedHookSlug(null);
      toast.showInfo(`Ação "${variables.slug}.ts" removida do pacote.`);
    },
    onError: (err) => toast.showError(err.message),
  });

  const linkGlobalPack = trpc.hookConfigurationRouter.linkGlobalHookPack.useMutation({
    onSuccess: (linked) => {
      invalidatePacks();
      onSelectPack(encodeHookPackId('project', linked.slug));
      toast.showSuccess(`Pacote "${linked.slug}" clonado literalmente em ./.agents/hooks/${linked.slug}.`);
    },
    onError: (err) => toast.showError(err.message),
  });

  const deletePack = trpc.hookConfigurationRouter.deleteDotAgentsHookPack.useMutation({
    onSuccess: () => {
      invalidatePacks();
      setConfirmDeletePack(false);
      onSelectPack(null);
      toast.showInfo(`Pacote "${pack?.slug ?? ''}" removido.`);
    },
    onError: (err) => toast.showError(err.message),
  });

  if (packsQuery.isLoading && !pack) {
    return (
      <div
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <InlineStatus icon="Refresh">{uiText('components.loading.9e0a40')}</InlineStatus>
      </div>
    );
  }

  if (packsQuery.isError && !pack) {
    return (
      <EmptyState
        icon="X"
        title={uiText('connectors.error.8dba36')}
        description={packsQuery.error?.message}
        tone="error"
        density="fill"
        actions={[
          {
            label: uiText('components.try.again.04fc24'),
            onClick: () => void packsQuery.refetch(),
          },
        ]}
      />
    );
  }

  if (!pack) {
    return (
      <EmptyState
        icon="Zap"
        title="Pacote de hooks não encontrado"
        description="Selecione outro pacote na lista à esquerda ou crie um novo pacote."
        density="fill"
      />
    );
  }

  const def = pack.definition;
  const packName = String(def.name ?? pack.slug);
  const packDescription = String(def.description ?? '') || pack.relativePath;
  const packEnabled = def.enabled !== false;
  const isReexport = pack.linkKind === 'reexport';
  const validSection = HOOK_PACK_SECTIONS.some((item) => item.id === section) ? section : 'hooks';
  const manifestDirty = manifestSource !== pack.source;
  const hookDirty = selectedEvent !== null && (activeHook ? hookSource !== activeHook.source : hookSource.trim().length > 0);
  const busy =
    savePackSource.isPending ||
    savePackHook.isPending ||
    setPackHookEnabled.isPending ||
    deletePackHook.isPending ||
    linkGlobalPack.isPending ||
    deletePack.isPending;

  const activeEventsCount = HOOK_EVENTS.filter((descriptor) => {
    const list = hooksByEvent.get(descriptor.event) ?? [];
    return list.some((item) => item.definition.enabled !== false);
  }).length;

  const toggleEventSelection = (eventName: DotAgentsHookEventName) => {
    if (selectedEvent === eventName) {
      setSelectedEvent(null);
      setSelectedHookSlug(null);
      return;
    }
    const existing = hooksByEvent.get(eventName) ?? [];
    setSelectedEvent(eventName);
    setSelectedHookSlug(existing[0]?.slug ?? null);
  };

  const handleSaveSelectedEvent = () => {
    if (!selectedEvent || isReexport || busy) return;
    const targetSlug = activeHook?.slug ?? selectedEvent;
    savePackHook.mutate({
      scope: pack.scope,
      projectId: pack.scope === 'project' ? projectId : null,
      packSlug: pack.slug,
      slug: targetSlug,
      source: hookSource,
    });
  };

  const headerActions = (
    <Inline gap={8} align="center" wrap>
      <Chip tone={pack.scope === 'project' ? 'ok' : 'accent'}>{pack.scope === 'project' ? 'Projeto' : '~/.agents'}</Chip>
      <Chip tone={activeEventsCount > 0 ? 'ok' : undefined} className="lk-mono">
        {activeEventsCount}/{HOOK_EVENTS.length} ativos
      </Chip>
      {pack.scope === 'user' && projectId && !pack.overriddenByProject ? (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => linkGlobalPack.mutate({ projectId, packSlug: pack.slug })}>
          <Icon name="FolderImport" size="sm" /> Clonar para este projeto
        </Button>
      ) : null}
      <Button
        size="sm"
        variant="ghost"
        aria-label={`Remover pacote ${packName}`}
        title="Remover pacote"
        disabled={busy}
        onClick={() => setConfirmDeletePack(true)}
      >
        <Icon name="Trash" size="sm" />
      </Button>
    </Inline>
  );

  return (
    <>
      <ResourceEditorShell
        resourceType="hooks"
        resourceName={packName}
        resourceDescription={packDescription}
        sections={HOOK_PACK_SECTIONS}
        activeSection={validSection}
        onSectionChange={onSectionChange}
        saveStatus={
          savePackSource.isPending || savePackHook.isPending || setPackHookEnabled.isPending
            ? 'saving'
            : savePackSource.isError || savePackHook.isError || setPackHookEnabled.isError
              ? 'error'
              : manifestDirty || (activeHook !== null && hookDirty)
                ? 'dirty'
                : 'saved'
        }
        headerActions={headerActions}
      >
        <div className={editorialStyles.flushDetailScroll}>
          <div className={editorialStyles.stack} style={{ maxWidth: 'var(--lk-content-max)', marginInline: 'auto' }}>
            {validSection === 'hooks' ? (
              <>
                {isReexport ? (
                  <InlineStatus tone="info">
                    Este pacote no projeto re-exporta o pacote global <code>{pack.linkedFrom}</code>. Para ativar, desativar ou editar ações individuais, abra o
                    pacote global em <code>~/.agents</code> ou personalize o <code>index.ts</code> na aba Configuração do Pacote.
                  </InlineStatus>
                ) : null}

                {!packEnabled ? (
                  <InlineStatus tone="warning">
                    Este pacote está marcado como <strong>desativado</strong> no <code>index.ts</code>. Nenhum dos eventos abaixo executará até o pacote ser
                    reativado.
                  </InlineStatus>
                ) : null}

                <HookModelsSelectorPanel
                  scope={pack.scope}
                  projectId={pack.scope === 'project' ? projectId : null}
                  packSlug={pack.slug}
                  currentModels={(def.models as DotAgentsHookModelsConfig | undefined) ?? null}
                  readOnly={isReexport}
                  onSaved={invalidatePacks}
                  toast={toast}
                />

                {eventFamilies.map(({ family, events }) => {
                  const familyActiveCount = events.filter((descriptor) => {
                    const list = hooksByEvent.get(descriptor.event) ?? [];
                    return list.some((item) => item.definition.enabled !== false);
                  }).length;

                  return (
                    <EditorialPanel
                      key={family}
                      eyebrow={uiText(`hooks.family.${family}`)}
                      title={uiText(`hooks.family.${family}`)}
                      badge={
                        <Chip tone={familyActiveCount > 0 ? 'ok' : undefined} className="lk-mono">
                          {familyActiveCount}/{events.length} ativos
                        </Chip>
                      }
                      flush
                    >
                      <div className={editorialStyles.rowList}>
                        {events.map((descriptor) => {
                          const eventHooks = hooksByEvent.get(descriptor.event) ?? [];
                          const primaryHook = eventHooks[0] ?? null;
                          const isConfigured = eventHooks.length > 0;
                          const isEventActive = eventHooks.some((item) => item.definition.enabled !== false);
                          const isSelected = selectedEvent === descriptor.event;

                          const actionSummary = isConfigured
                            ? eventHooks
                                .map((item) => {
                                  const desc = String(item.definition.description ?? '').trim();
                                  const name = String(item.definition.name ?? item.slug).trim();
                                  return desc ? `${name} — ${desc}` : name;
                                })
                                .join(' · ')
                            : `Nenhuma ação configurada · ${uiText(descriptor.helpKey)}`;

                          return (
                            <Fragment key={descriptor.event}>
                              <div
                                className={editorialStyles.rowItem}
                                style={{
                                  background: isSelected ? 'var(--lk-accent-soft)' : undefined,
                                  cursor: 'pointer',
                                }}
                                onClick={() => toggleEventSelection(descriptor.event)}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter' || event.key === ' ') {
                                    event.preventDefault();
                                    toggleEventSelection(descriptor.event);
                                  }
                                }}
                                role="button"
                                tabIndex={0}
                                aria-expanded={isSelected}
                              >
                                <div className={editorialStyles.rowItemText}>
                                  <div className={editorialStyles.panelTitleRow}>
                                    <span className={editorialStyles.rowItemTitle}>{uiText(descriptor.labelKey)}</span>
                                    <Chip className="lk-mono">{descriptor.event}</Chip>
                                    {isConfigured ? (
                                      <Chip tone={isEventActive ? 'ok' : 'run'}>{isEventActive ? 'Ativo' : 'Inativo'}</Chip>
                                    ) : (
                                      <Chip>Inativo</Chip>
                                    )}
                                    {eventHooks.length > 1 ? <Chip className="lk-mono">{eventHooks.length} ações</Chip> : null}
                                  </div>
                                  <Text as="span" size={12} tone={isConfigured ? 'secondary' : 'muted'}>
                                    {actionSummary}
                                  </Text>
                                </div>

                                <div className={editorialStyles.inlineActions}>
                                  {primaryHook && !isReexport ? (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      disabled={busy}
                                      aria-label={isEventActive ? `Desativar ${descriptor.event}` : `Ativar ${descriptor.event}`}
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        setPackHookEnabled.mutate({
                                          scope: pack.scope,
                                          projectId: pack.scope === 'project' ? projectId : null,
                                          packSlug: pack.slug,
                                          slug: primaryHook.slug,
                                          enabled: !isEventActive,
                                        });
                                      }}
                                    >
                                      {isEventActive ? 'Desativar' : 'Ativar'}
                                    </Button>
                                  ) : null}
                                  <Button
                                    size="sm"
                                    variant={isSelected ? 'default' : 'ghost'}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      toggleEventSelection(descriptor.event);
                                    }}
                                  >
                                    {isSelected ? 'Fechar' : isConfigured ? 'Editar' : 'Configurar'}
                                  </Button>
                                </div>
                              </div>

                              {isSelected ? (
                                <div
                                  style={{
                                    padding: '14px 18px 18px',
                                    borderTop: '1px solid var(--lk-border)',
                                    background: 'var(--lk-surface-2, var(--lk-bg-subtle))',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 12,
                                  }}
                                >
                                  <div
                                    className={editorialStyles.panelTitleRow}
                                    style={{
                                      justifyContent: 'space-between',
                                      flexWrap: 'wrap',
                                      gap: 8,
                                    }}
                                  >
                                    <div className={editorialStyles.inlineActions}>
                                      <Text as="span" size={12} tone="muted" className="lk-mono">
                                        {activeHook ? activeHook.relativePath : `${pack.relativePath.replace(/index\.ts$/, '')}${descriptor.event}.ts`}
                                      </Text>
                                      {selectedEventHooks.length > 1 ? (
                                        <div className={editorialStyles.inlineActions}>
                                          {selectedEventHooks.map((item) => (
                                            <Button
                                              key={item.slug}
                                              size="sm"
                                              variant={activeHook?.slug === item.slug ? 'default' : 'ghost'}
                                              onClick={() => setSelectedHookSlug(item.slug)}
                                            >
                                              {item.slug}.ts
                                            </Button>
                                          ))}
                                        </div>
                                      ) : null}
                                    </div>

                                    {!isReexport ? (
                                      <div className={editorialStyles.inlineActions}>
                                        {activeHook ? (
                                          <>
                                            <Button
                                              size="sm"
                                              variant="ghost"
                                              disabled={busy}
                                              onClick={() =>
                                                setPackHookEnabled.mutate({
                                                  scope: pack.scope,
                                                  projectId: pack.scope === 'project' ? projectId : null,
                                                  packSlug: pack.slug,
                                                  slug: activeHook.slug,
                                                  enabled: activeHook.definition.enabled === false,
                                                })
                                              }
                                            >
                                              {activeHook.definition.enabled === false ? 'Ativar' : 'Desativar'}
                                            </Button>
                                            <Button
                                              size="sm"
                                              variant="ghost"
                                              disabled={busy}
                                              aria-label={`Remover ação ${activeHook.slug}`}
                                              onClick={() => setPendingDeleteHook(activeHook.slug)}
                                            >
                                              <Icon name="Trash" size="sm" /> Remover ação
                                            </Button>
                                          </>
                                        ) : null}
                                        <Button
                                          size="sm"
                                          variant="primary"
                                          disabled={busy || (activeHook !== null && !hookDirty)}
                                          onClick={handleSaveSelectedEvent}
                                        >
                                          {savePackHook.isPending ? uiText('common.saving') : activeHook ? 'Salvar alterações' : 'Ativar e salvar hook'}
                                        </Button>
                                      </div>
                                    ) : null}
                                  </div>

                                  <Text as="p" size={12} tone="muted" style={{ margin: 0 }}>
                                    {uiText(descriptor.helpKey)}
                                  </Text>

                                  {activeHook ? (
                                    <HookModelsSelectorPanel
                                      scope={pack.scope}
                                      projectId={pack.scope === 'project' ? projectId : null}
                                      packSlug={pack.slug}
                                      hookSlug={activeHook.slug}
                                      currentModels={(activeHook.definition.models as DotAgentsHookModelsConfig | undefined) ?? null}
                                      readOnly={isReexport}
                                      compact
                                      onSaved={invalidatePacks}
                                      toast={toast}
                                    />
                                  ) : null}

                                  <MonacoCodeEditor
                                    ariaLabel={`Código do hook para ${descriptor.event}`}
                                    filePath={activeHook?.relativePath ?? `.agents/hooks/${pack.slug}/${descriptor.event}.ts`}
                                    language="typescript"
                                    height={320}
                                    readOnly={isReexport}
                                    value={hookSource}
                                    onChange={setHookSource}
                                    onSave={() => {
                                      if (!isReexport && !busy && (activeHook === null || hookDirty)) handleSaveSelectedEvent();
                                    }}
                                  />
                                </div>
                              ) : null}
                            </Fragment>
                          );
                        })}
                      </div>
                    </EditorialPanel>
                  );
                })}
              </>
            ) : (
              <>
                <EditorialPanel
                  eyebrow="Como funciona"
                  title="O que é o arquivo index.ts?"
                  description="Entenda o papel deste arquivo na configuração do pacote de hooks."
                >
                  <Text as="p" size={13} tone="secondary" style={{ margin: 0, lineHeight: 1.55 }}>
                    O arquivo <code>index.ts</code> é o registro central deste pacote de hooks: ele define o nome, a descrição, a versão, se o pacote inteiro
                    está ativo (<code>enabled</code>) e quais arquivos de hook são exportados juntos. Quando você seleciona este pacote na aba{' '}
                    <strong>Hooks</strong> de um agente, é este arquivo que o Lilka carrega.
                  </Text>
                  <div className={editorialStyles.inlineActions} style={{ flexWrap: 'wrap' }}>
                    <Chip>{packName}</Chip>
                    <Chip className="lk-mono">v{String(def.version ?? '1.0.0')}</Chip>
                    <Chip tone={packEnabled ? 'ok' : 'run'}>{packEnabled ? 'Pacote ativo' : 'Pacote desativado'}</Chip>
                    <Chip tone={pack.scope === 'project' ? 'ok' : 'accent'}>{pack.scope === 'project' ? 'Projeto' : '~/.agents'}</Chip>
                    <Chip className="lk-mono">
                      {activeEventsCount}/{HOOK_EVENTS.length} eventos ativos
                    </Chip>
                    {pack.linkKind === 'reexport' && pack.linkedFrom ? <Chip tone="ok">Re-export ({pack.linkedFrom})</Chip> : null}
                    {pack.overridesGlobal ? <Chip tone="accent">Override local</Chip> : null}
                  </div>
                </EditorialPanel>

                <EditorialPanel
                  eyebrow={pack.relativePath}
                  title="Código do pacote (index.ts)"
                  description="Edite diretamente o defineHookPack(...) para ajustar metadados, desativar o pacote inteiro ou reordenar os hooks."
                  actions={
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={busy || !manifestDirty}
                      onClick={() =>
                        savePackSource.mutate({
                          scope: pack.scope,
                          projectId: pack.scope === 'project' ? projectId : null,
                          packSlug: pack.slug,
                          source: manifestSource,
                        })
                      }
                    >
                      {savePackSource.isPending ? uiText('common.saving') : 'Salvar index.ts'}
                    </Button>
                  }
                >
                  <MonacoCodeEditor
                    ariaLabel={`${pack.slug}/index.ts`}
                    filePath={pack.relativePath || `.agents/hooks/${pack.slug}/index.ts`}
                    language="typescript"
                    height={380}
                    value={manifestSource}
                    onChange={setManifestSource}
                    onSave={() => {
                      if (!busy && manifestDirty) {
                        savePackSource.mutate({
                          scope: pack.scope,
                          projectId: pack.scope === 'project' ? projectId : null,
                          packSlug: pack.slug,
                          source: manifestSource,
                        });
                      }
                    }}
                  />
                </EditorialPanel>
              </>
            )}
          </div>
        </div>
      </ResourceEditorShell>

      <ConfirmDialog
        isOpen={confirmDeletePack}
        title="Remover pacote de hooks"
        message={`Deseja remover o pacote "${packName}" (${pack.relativePath}) e todos os hooks dentro dele?`}
        confirmLabel={uiText('components.delete.ee4f5a')}
        isPending={deletePack.isPending}
        errorMessage={deletePack.error?.message ?? null}
        onConfirm={() =>
          deletePack.mutate({
            scope: pack.scope,
            projectId: pack.scope === 'project' ? projectId : null,
            packSlug: pack.slug,
          })
        }
        onCancel={() => setConfirmDeletePack(false)}
      />

      <ConfirmDialog
        isOpen={pendingDeleteHook !== null}
        title="Remover ação do evento"
        message={pendingDeleteHook ? `Deseja remover "${pendingDeleteHook}.ts" do pacote "${packName}"?` : ''}
        confirmLabel={uiText('components.delete.ee4f5a')}
        isPending={deletePackHook.isPending}
        errorMessage={deletePackHook.error?.message ?? null}
        onConfirm={() => {
          if (!pendingDeleteHook) return;
          deletePackHook.mutate({
            scope: pack.scope,
            projectId: pack.scope === 'project' ? projectId : null,
            packSlug: pack.slug,
            slug: pendingDeleteHook,
          });
        }}
        onCancel={() => setPendingDeleteHook(null)}
      />
    </>
  );
}
