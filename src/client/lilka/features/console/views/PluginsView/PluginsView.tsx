import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Grid, Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import frame from '@/client/lilka/features/console/consolePageFrame.module.css';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './PluginsView.module.css';

export function PluginsView() {
  const [sourcePath, setSourcePath] = useState('');
  const [gitRepo, setGitRepo] = useState('');
  const [selectedMarketplacePlugin, setSelectedMarketplacePlugin] = useState('');
  const [format, setFormat] = useState<'codex' | 'claude' | ''>('');
  const [scope, setScope] = useState<'personal' | 'project'>('personal');
  const [projectId, setProjectId] = useState('');
  const [secretValues, setSecretValues] = useState<Record<string, string>>({});
  const [expandedPluginId, setExpandedPluginId] = useState<string | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<{ id: string; name: string; components: number } | null>(null);
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
  const actionFeedback = {
    onMutate: ({ pluginId }: { pluginId: string }) => setActionErrors((current) => ({ ...current, [pluginId]: '' })),
    onError: (error: { message: string }, { pluginId }: { pluginId: string }) => setActionErrors((current) => ({ ...current, [pluginId]: error.message })),
  };
  const plugins = trpc.pluginRouter.listPlugins.useQuery();
  const projects = trpc.projectRouter.queryProjects.useQuery();
  const versions = trpc.pluginRouter.listPluginVersions.useQuery(
    { pluginId: expandedPluginId ?? '00000000-0000-0000-0000-000000000000' },
    { enabled: Boolean(expandedPluginId) },
  );
  const utils = trpc.useUtils();
  const refresh = async () => utils.pluginRouter.listPlugins.invalidate();
  const inspect = trpc.pluginRouter.inspectPlugin.useMutation();
  const inspectGit = trpc.pluginRouter.inspectPluginFromGit.useMutation();
  const importPlugin = trpc.pluginRouter.importPlugin.useMutation({
    onSuccess: async () => {
      inspect.reset();
      await refresh();
    },
  });
  const importGitPlugin = trpc.pluginRouter.importPluginFromGit.useMutation({
    onSuccess: async () => {
      inspectGit.reset();
      await refresh();
    },
  });
  const trust = trpc.pluginRouter.setPluginTrust.useMutation({ ...actionFeedback, onSuccess: refresh });
  const activate = trpc.pluginRouter.activatePluginVersion.useMutation({
    ...actionFeedback,
    onSuccess: async () => {
      await refresh();
      await utils.pluginRouter.listPluginVersions.invalidate();
    },
  });
  const setSecret = trpc.pluginRouter.setPluginSecret.useMutation({ ...actionFeedback, onSuccess: refresh });
  const deleteSecret = trpc.pluginRouter.deletePluginSecret.useMutation({ ...actionFeedback, onSuccess: refresh });
  const remove = trpc.pluginRouter.removePlugin.useMutation({
    onSuccess: async () => {
      setPendingRemoval(null);
      await refresh();
    },
  });
  const isPluginPending = (pluginId: string) =>
    [trust, activate, setSecret, deleteSecret].some((mutation) => mutation.isPending && mutation.variables?.pluginId === pluginId);
  const activeInspection = inspectGit.data ?? inspect.data;
  const gitInspection = inspectGit.data;
  const chooseSource = async () => {
    const selected = await window.electronAPI?.selectPluginSource?.();
    if (selected) {
      setSourcePath(selected);
      inspect.reset();
      inspectGit.reset();
    }
  };
  const inspectSource = () => {
    inspectGit.reset();
    if (gitRepo.trim()) {
      inspectGit.mutate({
        repo: gitRepo.trim(),
        format: format || undefined,
        pluginName: selectedMarketplacePlugin || undefined,
      });
      return;
    }
    if (sourcePath.trim()) inspect.mutate({ sourcePath: sourcePath.trim(), format: format || undefined });
  };
  const install = () => {
    if (gitRepo.trim()) {
      importGitPlugin.mutate({
        repo: gitRepo.trim(),
        format: format || undefined,
        pluginName: selectedMarketplacePlugin || undefined,
        scope,
        projectId: scope === 'project' ? projectId : undefined,
      });
      return;
    }
    importPlugin.mutate({ sourcePath: sourcePath.trim(), format: format || undefined, scope, projectId: scope === 'project' ? projectId : undefined });
  };

  const pluginList = plugins.data ?? [];
  const trustedCount = pluginList.filter((plugin) => plugin.trusted).length;
  const pendingSecretsCount = pluginList.reduce((acc, plugin) => acc + plugin.secrets.filter((secret) => !secret.configured).length, 0);

  return (
    <ContentShell
      breadcrumbs={['Console', 'Plugins']}
      title="Plugins"
      description={uiText('console.import.native.codex.and.claude.packages.from.a.folder.d08b6e')}
      icon="Box"
      constrainWidth={false}
    >
      <div className={frame.page}>
        <section className={frame.kpiGrid3} aria-label="Plugins">
          <div className={frame.kpiCard}>
            <div className={frame.kpiLabelRow}>
              <span className={frame.kpiLabel}>{uiText('console.plugins.kpi.installed')}</span>
            </div>
            <span className={frame.kpiValue}>{pluginList.length}</span>
          </div>
          <div className={frame.kpiCard}>
            <div className={frame.kpiLabelRow}>
              <span className={frame.kpiDotOk} aria-hidden="true" />
              <span className={frame.kpiLabel}>{uiText('console.plugins.kpi.trusted')}</span>
            </div>
            <span className={frame.kpiValue}>{trustedCount}</span>
          </div>
          <div className={frame.kpiCard}>
            <div className={frame.kpiLabelRow}>
              {pendingSecretsCount > 0 ? <span className={frame.kpiDotWarn} aria-hidden="true" /> : null}
              <span className={frame.kpiLabel}>{uiText('console.plugins.kpi.pendingSecrets')}</span>
            </div>
            <span className={frame.kpiValue}>{pendingSecretsCount}</span>
          </div>
        </section>

        <section className={styles.root}>
          <article className={frame.sectionCard}>
            <div className={frame.sectionHeader}>
              <div className={frame.sectionTitleGroup}>
                <h2 className={frame.sectionTitle}>{uiText('console.import.plugin.f99a11')}</h2>
              </div>
            </div>
            <div className={styles.panelBody}>
              <Grid gap={8}>
                <label htmlFor="plugin-git-repo" className={styles.label}>
                  {uiText('console.github.repository.e1cf8f')}
                </label>
                <input
                  id="plugin-git-repo"
                  aria-label={uiText('aria.gitRepository')}
                  value={gitRepo}
                  onChange={(event) => {
                    setGitRepo(event.target.value);
                    inspectGit.reset();
                    inspect.reset();
                  }}
                  placeholder="owner/repo ou owner/repo@tag"
                  className={styles.controlInput}
                  style={inputStyle}
                />
              </Grid>
              <Inline gap={12} wrap align="end">
                <label className={styles.pathField}>
                  <span className={styles.label}>{uiText('console.folder.or.zip.archive.b02906')}</span>
                  <input
                    aria-label={uiText('aria.pluginPath')}
                    value={sourcePath}
                    onChange={(event) => {
                      setSourcePath(event.target.value);
                      inspect.reset();
                      inspectGit.reset();
                    }}
                    placeholder={uiText('console.local.folder.or.zip.archive.664abd')}
                    className={styles.controlInput}
                    style={inputStyle}
                  />
                </label>
                <Button type="button" size="sm" className={styles.inlineActionBtn} onClick={chooseSource} disabled={!window.electronAPI?.selectPluginSource}>
                  {uiText('components.select.0f0431')}
                </Button>
                <label className={styles.formatField}>
                  <span className={styles.label}>{uiText('components.plugin.format.801543')}</span>
                  <select
                    className={`lk-select lk-control-compact ${styles.inlineSelect}`}
                    aria-label={uiText('aria.pluginFormat')}
                    value={format}
                    onChange={(event) => {
                      setFormat(event.target.value as typeof format);
                      inspect.reset();
                      inspectGit.reset();
                    }}
                  >
                    <option value="">{uiText('components.detect.format.e48d30')}</option>
                    <option value="codex">Codex</option>
                    <option value="claude">Claude</option>
                  </select>
                </label>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className={styles.inlineActionBtn}
                  onClick={inspectSource}
                  disabled={(!sourcePath.trim() && !gitRepo.trim()) || inspect.isPending || inspectGit.isPending}
                >
                  {uiText('components.inspect.2c1091')}
                </Button>
              </Inline>
              {inspect.error || inspectGit.error || importPlugin.error || importGitPlugin.error ? (
                <InlineStatus tone="error" compact>
                  {(inspect.error ?? inspectGit.error ?? importPlugin.error ?? importGitPlugin.error)?.message}
                </InlineStatus>
              ) : null}
              {activeInspection ? (
                <Grid gap={8} className={styles.inspectionBox}>
                  <div>
                    <strong>{activeInspection.name}</strong> · {activeInspection.format} · {activeInspection.version} ·{' '}
                    {activeInspection.license ?? uiText('console.no.license.declared.15c9ce')}
                    {'repository' in (gitInspection ?? {}) && gitInspection ? (
                      <div className={styles.muted}>
                        {gitInspection.repository}@{gitInspection.resolvedRef}
                      </div>
                    ) : null}
                  </div>
                  {gitInspection?.marketplace ? (
                    <Grid gap={6}>
                      <span className={styles.label}>{uiText('components.marketplace.detected.choose.the.plugin.9c3daf')}</span>
                      <select
                        className={`lk-select lk-control-compact ${styles.inlineSelect}`}
                        aria-label={uiText('aria.marketplacePlugin')}
                        value={selectedMarketplacePlugin}
                        onChange={(event) => {
                          setSelectedMarketplacePlugin(event.target.value);
                          inspectGit.reset();
                        }}
                      >
                        <option value="">{uiText('components.select.eafa95')}</option>
                        {gitInspection.marketplace.plugins.map((plugin) => (
                          <option key={plugin.name} value={plugin.name}>
                            {plugin.name}
                          </option>
                        ))}
                      </select>
                    </Grid>
                  ) : null}
                  <div>
                    {activeInspection.components.map((component) => (
                      <div key={component.ref} className={styles.componentRow}>
                        <code>{component.namespace}</code> · {component.kind} · {component.compatibility}
                      </div>
                    ))}
                  </div>
                  {activeInspection.diagnostics.map((diagnostic) => (
                    <InlineStatus key={`${diagnostic.code}-${diagnostic.message}`} tone={diagnostic.severity === 'error' ? 'error' : 'info'} compact>
                      {diagnostic.severity}: {diagnostic.message}
                    </InlineStatus>
                  ))}
                  <Inline gap={8} wrap align="center">
                    <select
                      className={`lk-select lk-control-compact ${styles.inlineSelect}`}
                      aria-label={uiText('console.installation.scope.802827')}
                      value={scope}
                      onChange={(event) => setScope(event.target.value as typeof scope)}
                    >
                      <option value="personal">{uiText('components.personal.ac82b6')}</option>
                      <option value="project">{uiText('console.project.a29580')}</option>
                    </select>
                    {scope === 'project' ? (
                      <select
                        className={`lk-select lk-control-compact ${styles.inlineSelect}`}
                        aria-label={uiText('aria.project')}
                        value={projectId}
                        onChange={(event) => setProjectId(event.target.value)}
                      >
                        <option value="">{uiText('console.select.a.project.4e671f')}</option>
                        {projects.data?.map((project) => (
                          <option key={project.id} value={project.id}>
                            {project.name}
                          </option>
                        ))}
                      </select>
                    ) : null}
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={install}
                      disabled={
                        importPlugin.isPending ||
                        importGitPlugin.isPending ||
                        activeInspection.diagnostics.some((item) => item.severity === 'error') ||
                        (scope === 'project' && !projectId) ||
                        (Boolean('marketplace' in activeInspection && activeInspection.marketplace) && !selectedMarketplacePlugin)
                      }
                    >
                      {uiText('console.import.for.review.71a220')}
                    </Button>
                  </Inline>
                </Grid>
              ) : null}
            </div>
          </article>
          {plugins.isLoading ? <InlineStatus compact>{uiText('console.loading.plugins.f84c13')}</InlineStatus> : null}
          {plugins.data?.length === 0 ? <EmptyState icon="Box" title={uiText('console.no.imported.plugins.1035a5')} density="panel" /> : null}
          {plugins.data?.map((plugin) => (
            <article key={plugin.id} className={styles.panel}>
              <Inline as="header" justify="between" gap={12} align="start">
                <div>
                  <strong>{plugin.name}</strong>
                  <div className={styles.muted}>
                    {plugin.format} · {plugin.version} · {plugin.digest.slice(0, 12)} · {plugin.scope} · {plugin.status}
                  </div>
                </div>
                <Inline gap={6} wrap align="center">
                  <Button type="button" size="sm" variant="ghost" onClick={() => setExpandedPluginId(expandedPluginId === plugin.id ? null : plugin.id)}>
                    {expandedPluginId === plugin.id ? uiText('console.close.versions.9871a5') : uiText('chat.versions.0529ad')}
                  </Button>
                  {plugin.trusted ? (
                    <Button type="button" size="sm" disabled={isPluginPending(plugin.id)} onClick={() => trust.mutate({ pluginId: plugin.id, trusted: false })}>
                      {uiText('console.disable.79db9f')}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => trust.mutate({ pluginId: plugin.id, trusted: true })}
                      disabled={isPluginPending(plugin.id) || plugin.secrets.some((secret) => !secret.configured)}
                    >
                      {uiText('console.reviewed.activate.d433e8')}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={isPluginPending(plugin.id)}
                    onClick={() => setPendingRemoval({ id: plugin.id, name: plugin.name, components: plugin.components.length })}
                  >
                    {uiText('components.remove.plugin.460001')}
                  </Button>
                </Inline>
              </Inline>
              {isPluginPending(plugin.id) ? <InlineStatus compact>{uiText('console.applying.change.14899e')}</InlineStatus> : null}
              {actionErrors[plugin.id] ? (
                <InlineStatus tone="error" compact>
                  {actionErrors[plugin.id]}
                </InlineStatus>
              ) : null}
              {plugin.degradedReason ? (
                <InlineStatus tone="error" compact>
                  {plugin.degradedReason}
                </InlineStatus>
              ) : null}
              {plugin.pendingVersionId ? (
                <InlineStatus compact>{uiText('console.an.imported.version.awaits.review.open.versions.to.inspect.96534b')}</InlineStatus>
              ) : null}
              <div>
                {plugin.components.map((component) => (
                  <Text key={component.id} as="div" size={13}>
                    <code>{component.namespace}</code> · {component.kind} · {component.compatibility}
                    {component.requiredSecrets.length ? ` · secrets: ${component.requiredSecrets.join(', ')}` : ''}
                  </Text>
                ))}
              </div>
              {plugin.secrets.map((secret) => {
                const key = `${plugin.id}:${secret.name}`;
                return (
                  <Inline key={secret.name} gap={8} align="center" wrap>
                    <code>{secret.name}</code>
                    <span className={styles.muted}>{secret.configured ? uiText('components.configured.c94bb0') : uiText('console.pending.76603d')}</span>
                    <input
                      className={styles.controlInput}
                      style={inputStyle}
                      type="password"
                      aria-label={`Secret ${secret.name}`}
                      value={secretValues[key] ?? ''}
                      onChange={(event) => setSecretValues((current) => ({ ...current, [key]: event.target.value }))}
                      placeholder={uiText('components.local.value.a717c6')}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      disabled={isPluginPending(plugin.id) || !secretValues[key]}
                      onClick={() => secretValues[key] && setSecret.mutate({ pluginId: plugin.id, name: secret.name, value: secretValues[key] })}
                    >
                      {uiText('chat.save.93bf2d')}
                    </Button>
                    {secret.configured ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isPluginPending(plugin.id)}
                        onClick={() => deleteSecret.mutate({ pluginId: plugin.id, name: secret.name })}
                      >
                        {uiText('chat.remove.4bd4ea')}
                      </Button>
                    ) : null}
                  </Inline>
                );
              })}
              {expandedPluginId === plugin.id ? (
                <Grid gap={6}>
                  <strong>{uiText('chat.versions.0529ad')}</strong>
                  {versions.data?.map((version) => (
                    <Inline key={version.id} justify="between" gap={8} align="center">
                      <span>
                        {version.version} · {version.digest.slice(0, 12)} · {version.provenance}
                      </span>
                      {version.id !== plugin.activeVersionId ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={isPluginPending(plugin.id)}
                          onClick={() => activate.mutate({ pluginId: plugin.id, versionId: version.id })}
                        >
                          {uiText('console.review.and.activate.e29034')}
                        </Button>
                      ) : (
                        <span className={styles.muted}>{uiText('components.active.1b9e54')}</span>
                      )}
                    </Inline>
                  ))}
                </Grid>
              ) : null}
              {plugin.diagnostics.map((diagnostic) => (
                <InlineStatus key={`${diagnostic.code}-${diagnostic.message}`} tone={diagnostic.severity === 'error' ? 'error' : 'info'} compact>
                  {diagnostic.severity}: {diagnostic.message}
                </InlineStatus>
              ))}
            </article>
          ))}
        </section>
      </div>
      <ConfirmDialog
        isOpen={Boolean(pendingRemoval)}
        title={uiText('components.remove.plugin.460001')}
        message={
          pendingRemoval
            ? uiText('console.remove.projected.component.s.will.be.retired.and.e42228', { value0: pendingRemoval.name, value1: pendingRemoval.components })
            : ''
        }
        confirmLabel={uiText('components.remove.plugin.460001')}
        cancelLabel={uiText('components.cancel.c111e0')}
        variant="danger"
        isPending={remove.isPending}
        errorMessage={remove.error?.message ?? null}
        onConfirm={() => pendingRemoval && remove.mutate({ pluginId: pendingRemoval.id })}
        onCancel={() => {
          if (!remove.isPending) setPendingRemoval(null);
        }}
      />
    </ContentShell>
  );
}
