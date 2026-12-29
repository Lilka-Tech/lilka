import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Text } from '@/client/lilka/components/ui/text';
import { ConsoleBackButton } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import {
  CONSOLE_HOOK_TRIGGERS,
  type ConsoleHookItem,
  type ConsoleHookSourceKind,
  type ConsoleHookStatus,
  type ConsoleHookTrigger,
  useConsoleIntelligenceInventory,
} from '@/client/lilka/features/console/hooks/useConsoleIntelligenceInventory';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './ConsoleHooksView.module.css';

function triggerDescription(trigger: ConsoleHookTrigger): string {
  switch (trigger) {
    case 'SessionStart':
      return uiText('console.hooks.trigger.SessionStart.desc');
    case 'PreToolUse':
      return uiText('console.hooks.trigger.PreToolUse.desc');
    case 'Compact':
      return uiText('console.hooks.trigger.Compact.desc');
    case 'Stop':
      return uiText('console.hooks.trigger.Stop.desc');
  }
}

function sourceKindLabel(kind: ConsoleHookSourceKind, packName: string | null): string {
  if (kind === 'pack') return packName ? `${uiText('console.hooks.source.pack')} · ${packName}` : uiText('console.hooks.source.pack');
  if (kind === 'memory') return uiText('console.hooks.source.memory');
  return uiText('console.hooks.source.event');
}

function scopeDisplayLabel(hook: ConsoleHookItem): string {
  if (hook.scope === 'subproject') {
    const base = hook.projectName ?? uiText('console.tools.scope.project');
    return `${uiText('console.tools.scope.subproject')} · ${base}${hook.subprojectPath ? `/${hook.subprojectPath}` : ''}`;
  }
  if (hook.scope === 'project') {
    return hook.projectName ?? uiText('console.tools.scope.project');
  }
  return uiText('console.tools.scope.user');
}

function statusLabel(status: ConsoleHookStatus): string {
  if (status === 'disabled') return uiText('console.hooks.status.disabled');
  if (status === 'overridden') return uiText('console.hooks.status.overridden');
  return uiText('console.hooks.status.active');
}

function statusClasses(status: ConsoleHookStatus): { text: string; dot: string } {
  if (status === 'disabled') return { text: styles.statusDisabled, dot: styles.statusDotDisabled };
  if (status === 'overridden') return { text: styles.statusOverridden, dot: styles.statusDotOverridden };
  return { text: styles.statusActive, dot: styles.statusDotActive };
}

function HookDetailView({ hook, onBack }: { hook: ConsoleHookItem; onBack: () => void }) {
  const navigate = useNavigate();
  const statusStyle = statusClasses(hook.status);

  const handleOpenInProject = () => {
    if (!hook.projectId) return;
    navigate(`/projects/${hook.projectId}/harness/resources/hooks`);
  };

  return (
    <ContentShell
      breadcrumbs={['Console', uiText('console.nav.group.intelligence'), uiText('console.nav.hooks'), hook.name]}
      title={hook.name}
      description={`${hook.trigger} · ${scopeDisplayLabel(hook)}`}
      icon="Zap"
      headerActions={<ConsoleBackButton onClick={onBack} />}
    >
      <div className={styles.detailStack}>
        <section className={styles.detailCard}>
          <div className={styles.detailHeader}>
            <Icon name="Zap" size="md" />
            <h2 className={styles.detailTitle}>{hook.name}</h2>
            <span className={styles.eventPill}>{hook.trigger}</span>
            <span className={`${styles.statusCell} ${statusStyle.text}`}>
              <span className={`${styles.statusDot} ${statusStyle.dot}`} aria-hidden="true" />
              {statusLabel(hook.status)}
            </span>
          </div>

          {hook.description ? <p className={styles.detailDescription}>{hook.description}</p> : null}

          <div className={styles.metaGrid}>
            <div className={styles.metaField}>
              <span className={styles.metaLabel}>{uiText('console.hooks.eventLabel')}</span>
              <span className={styles.metaMono}>{hook.runtimeEvent}</span>
            </div>
            <div className={styles.metaField}>
              <span className={styles.metaLabel}>{uiText('console.hooks.scopeLabel')}</span>
              <span className={styles.metaValue}>{scopeDisplayLabel(hook)}</span>
            </div>
            <div className={styles.metaField}>
              <span className={styles.metaLabel}>{uiText('console.hooks.statusLabel')}</span>
              <span className={styles.metaValue}>{statusLabel(hook.status)}</span>
            </div>
            <div className={styles.metaField}>
              <span className={styles.metaLabel}>{uiText('console.tools.pathLabel')}</span>
              <span className={styles.metaMono}>{hook.relativePath}</span>
            </div>
            {hook.action ? (
              <div className={styles.metaField}>
                <span className={styles.metaLabel}>{uiText('console.hooks.actionLabel')}</span>
                <span className={styles.metaMono}>{hook.action}</span>
              </div>
            ) : null}
          </div>

          {hook.projectId ? (
            <div>
              <Button size="sm" variant="default" onClick={handleOpenInProject}>
                <Icon name="Arrow" size="sm" />
                {uiText('console.hooks.openInProject')}
              </Button>
            </div>
          ) : null}
        </section>

        {hook.source ? (
          <section className={styles.sourcePanel}>
            <div className={styles.sourceHeader}>
              <Text as="span" size={11} weight={600} tone="muted">
                {uiText('console.tools.sourcePreview')}
              </Text>
              <span className={styles.metaMono}>{hook.relativePath}</span>
            </div>
            <pre className={styles.sourceCode}>
              <code>{hook.source}</code>
            </pre>
          </section>
        ) : null}
      </div>
    </ContentShell>
  );
}

export function ConsoleHooksView() {
  const { hooks, projects, isLoadingHooks, hasHooksError } = useConsoleIntelligenceInventory();
  const [search, setSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<string>('all');
  const [triggerFilter, setTriggerFilter] = useState<'all' | ConsoleHookTrigger>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const navigate = useNavigate();

  const baseFilteredHooks = useMemo(() => {
    const term = search.trim().toLowerCase();
    return hooks.filter((hook) => {
      if (scopeFilter === 'user' && hook.scope !== 'user') return false;
      if (scopeFilter === 'project-specific' && hook.scope === 'user') return false;
      if (scopeFilter !== 'all' && scopeFilter !== 'user' && scopeFilter !== 'project-specific' && hook.projectId !== scopeFilter) return false;
      if (!term) return true;
      const hay =
        `${hook.name} ${hook.description ?? ''} ${hook.trigger} ${hook.runtimeEvent} ${hook.packName ?? ''} ${hook.relativePath} ${hook.projectName ?? ''} ${hook.action ?? ''}`.toLowerCase();
      return hay.includes(term);
    });
  }, [hooks, scopeFilter, search]);

  const filteredHooks = useMemo(
    () => (triggerFilter === 'all' ? baseFilteredHooks : baseFilteredHooks.filter((hook) => hook.trigger === triggerFilter)),
    [baseFilteredHooks, triggerFilter],
  );

  const groupedByTrigger = useMemo(
    () =>
      CONSOLE_HOOK_TRIGGERS.filter((trigger) => triggerFilter === 'all' || triggerFilter === trigger).map((trigger) => ({
        trigger,
        items: filteredHooks.filter((hook) => hook.trigger === trigger),
      })),
    [filteredHooks, triggerFilter],
  );

  const detailHook = useMemo(() => (detailId ? (hooks.find((hook) => hook.id === detailId) ?? null) : null), [hooks, detailId]);
  const inspectorHook = useMemo(
    () => (selectedId ? (filteredHooks.find((hook) => hook.id === selectedId) ?? filteredHooks[0] ?? null) : (filteredHooks[0] ?? null)),
    [filteredHooks, selectedId],
  );

  if (detailHook) {
    return <HookDetailView hook={detailHook} onBack={() => setDetailId(null)} />;
  }

  return (
    <ContentShell
      breadcrumbs={['Console', uiText('console.nav.group.intelligence'), uiText('console.nav.hooks')]}
      title={uiText('console.nav.hooks')}
      description={uiText('console.hooks.description')}
      icon="Zap"
    >
      <div className={styles.root}>
        <div className={styles.toolbarStack}>
          <div className={styles.toolbar}>
            <div className={styles.searchBox}>
              <Icon name="Search" size="sm" className={styles.searchIcon} />
              <input
                type="search"
                aria-label={uiText('console.hooks.searchPlaceholder')}
                placeholder={uiText('console.hooks.searchPlaceholder')}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className={styles.searchInput}
              />
            </div>

            <select
              aria-label={uiText('console.hooks.scopeFilterLabel')}
              value={scopeFilter}
              onChange={(event) => setScopeFilter(event.target.value)}
              className={styles.scopeSelect}
            >
              <option value="all">{uiText('console.hooks.allScopes')}</option>
              <option value="user">{uiText('console.scope.section.global')}</option>
              <option value="project-specific">{uiText('console.scope.section.projectSpecific')}</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.triggerTabs} role="tablist" aria-label={uiText('console.nav.hooks')}>
            <button
              type="button"
              role="tab"
              aria-selected={triggerFilter === 'all'}
              className={triggerFilter === 'all' ? `${styles.triggerTab} ${styles.triggerTabActive}` : styles.triggerTab}
              onClick={() => setTriggerFilter('all')}
            >
              <span>All</span>
              <span className={styles.triggerTabCount}>{baseFilteredHooks.length}</span>
            </button>
            {CONSOLE_HOOK_TRIGGERS.map((trigger) => {
              const count = baseFilteredHooks.filter((hook) => hook.trigger === trigger).length;
              const active = triggerFilter === trigger;
              return (
                <button
                  key={trigger}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={active ? `${styles.triggerTab} ${styles.triggerTabActive}` : styles.triggerTab}
                  onClick={() => setTriggerFilter(trigger)}
                >
                  <span>{trigger}</span>
                  <span className={styles.triggerTabCount}>{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {hasHooksError ? (
          <InlineStatus tone="error" compact>
            {uiText('console.could.not.load.the.intelligence.catalog.f7c852')}
          </InlineStatus>
        ) : null}

        {isLoadingHooks && hooks.length === 0 ? (
          <InlineStatus icon="Refresh" compact>
            {uiText('harness.hooks.loadingPacks')}
          </InlineStatus>
        ) : filteredHooks.length === 0 && !isLoadingHooks ? (
          <EmptyState icon="Zap" title={uiText('console.hooks.emptyTitle')} description={uiText('console.hooks.emptyDescription')} density="panel" />
        ) : (
          <div className={styles.splitLayout}>
            <div className={styles.tablesColumn}>
              {groupedByTrigger.map(({ trigger, items }) => (
                <section key={trigger} className={styles.triggerSection} data-hook-trigger={trigger}>
                  <header className={styles.triggerHeader}>
                    <div className={styles.triggerHeadingGroup}>
                      <h2 className={styles.triggerTitle}>{trigger}</h2>
                      <span className={styles.triggerDesc}>{triggerDescription(trigger)}</span>
                    </div>
                    <span className={styles.triggerCount}>{items.length}</span>
                  </header>

                  {items.length === 0 ? (
                    <div className={styles.emptyTrigger}>{uiText('console.hooks.emptyEvent')}</div>
                  ) : (
                    <ul className={styles.hookList}>
                      {items.map((hook) => {
                        const statusStyle = statusClasses(hook.status);
                        const isSelected = inspectorHook?.id === hook.id;
                        return (
                          <li key={hook.id} className={styles.hookListItem}>
                            <button
                              type="button"
                              className={isSelected ? `${styles.hookRow} ${styles.hookRowSelected}` : styles.hookRow}
                              onClick={() => setSelectedId(hook.id)}
                              onDoubleClick={() => setDetailId(hook.id)}
                            >
                              <span className={styles.hookIdentity}>
                                <span className={styles.hookNameRow}>
                                  <span className={styles.hookName}>{hook.name}</span>
                                  <span className={styles.hookSourceTag}>({sourceKindLabel(hook.sourceKind, hook.packName)})</span>
                                </span>
                                <span className={styles.hookDesc}>{hook.description ?? hook.relativePath}</span>
                              </span>

                              <span className={styles.eventPill}>{hook.runtimeEvent}</span>

                              <span className={hook.scope === 'subproject' ? `${styles.scopePill} ${styles.scopePillSubproject}` : styles.scopePill}>
                                {scopeDisplayLabel(hook)}
                              </span>

                              <span className={`${styles.statusCell} ${statusStyle.text}`}>
                                <span className={`${styles.statusDot} ${statusStyle.dot}`} aria-hidden="true" />
                                {statusLabel(hook.status)}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              ))}
            </div>

            {inspectorHook ? (
              <aside className={styles.inspectorDrawer} aria-label={inspectorHook.name}>
                <div className={styles.inspectorHeader}>
                  <span className={styles.inspectorEyebrow}>Inspector</span>
                  <span className={`${styles.statusCell} ${statusClasses(inspectorHook.status).text}`}>
                    <span className={`${styles.statusDot} ${statusClasses(inspectorHook.status).dot}`} aria-hidden="true" />
                    {statusLabel(inspectorHook.status)}
                  </span>
                </div>
                <h3 className={styles.inspectorTitle}>{inspectorHook.name}</h3>
                <div className={styles.metaField}>
                  <span className={styles.metaLabel}>{uiText('console.tools.pathLabel')}</span>
                  <span className={styles.metaMono}>{inspectorHook.relativePath}</span>
                </div>
                <div className={styles.metaField}>
                  <span className={styles.metaLabel}>{uiText('console.hooks.eventLabel')}</span>
                  <span className={styles.metaMono}>{inspectorHook.runtimeEvent}</span>
                </div>
                <div className={styles.metaField}>
                  <span className={styles.metaLabel}>{uiText('console.hooks.scopeLabel')}</span>
                  <span className={styles.metaValue}>{scopeDisplayLabel(inspectorHook)} · Subproject &gt; Project &gt; User</span>
                </div>
                {inspectorHook.source ? (
                  <pre className={styles.inspectorCode}>
                    <code>{inspectorHook.source.split('\n').slice(0, 12).join('\n')}</code>
                  </pre>
                ) : null}
                <div className={styles.actionsRow}>
                  <Button size="sm" variant="default" onClick={() => setDetailId(inspectorHook.id)}>
                    {uiText('console.tools.sourcePreview')}
                  </Button>
                  {inspectorHook.projectId ? (
                    <Button size="sm" variant="ghost" onClick={() => navigate(`/projects/${inspectorHook.projectId}/harness/resources/hooks`)}>
                      {uiText('console.hooks.openInProject')}
                    </Button>
                  ) : null}
                </div>
              </aside>
            ) : null}
          </div>
        )}
      </div>
    </ContentShell>
  );
}
