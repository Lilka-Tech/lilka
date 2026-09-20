import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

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

  return (
    <ContentShell
      breadcrumbs={['Console', 'Plugins']}
      title="Plugins"
      description={uiText('console.import.native.codex.and.claude.packages.from.a.folder.d08b6e')}
      icon="Box"
    >
      <section style={{ display: 'grid', gap: 16, maxWidth: 1040 }}>
        <article style={panelStyle}>
          <strong>{uiText('console.import.plugin.f99a11')}</strong>
          <div style={{ display: 'grid', gap: 8 }}>
            <label htmlFor="plugin-git-repo" style={labelStyle}>
              {uiText('console.github.repository.e1cf8f')}
            </label>
            <input
              id="plugin-git-repo"
              aria-label="Git repository"
              value={gitRepo}
              onChange={(event) => {
                setGitRepo(event.target.value);
                inspectGit.reset();
                inspect.reset();
              }}
              placeholder="owner/repo ou owner/repo@tag"
              style={inputStyle}
            />
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
            <label style={{ ...labelStyle, display: 'grid', gap: 6, flex: '1 1 320px' }}>
              <span>{uiText('console.folder.or.zip.archive.b02906')}</span>
              <input
                aria-label="Plugin path"
                value={sourcePath}
                onChange={(event) => {
                  setSourcePath(event.target.value);
                  inspect.reset();
                  inspectGit.reset();
                }}
                placeholder={uiText('console.local.folder.or.zip.archive.664abd')}
                style={inputStyle}
              />
            </label>
            <Button type="button" onClick={chooseSource} disabled={!window.electronAPI?.selectPluginSource}>
              {uiText('components.select.0f0431')}
            </Button>
            <label style={{ ...labelStyle, display: 'grid', gap: 6, minWidth: 160 }}>
              <span>{uiText('components.plugin.format.801543')}</span>
              <select
                className="lk-select lk-control-compact"
                aria-label="Plugin format"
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
            <Button type="button" onClick={inspectSource} disabled={(!sourcePath.trim() && !gitRepo.trim()) || inspect.isPending || inspectGit.isPending}>
              {uiText('components.inspect.2c1091')}
            </Button>
          </div>
          {inspect.error || inspectGit.error || importPlugin.error || importGitPlugin.error ? (
            <p role="alert">{(inspect.error ?? inspectGit.error ?? importPlugin.error ?? importGitPlugin.error)?.message}</p>
          ) : null}
          {activeInspection ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <div>
                <strong>{activeInspection.name}</strong> · {activeInspection.format} · {activeInspection.version} ·{' '}
                {activeInspection.license ?? uiText('console.no.license.declared.15c9ce')}
                {'repository' in (gitInspection ?? {}) && gitInspection ? (
                  <div style={mutedStyle}>
                    {gitInspection.repository}@{gitInspection.resolvedRef}
                  </div>
                ) : null}
              </div>
              {gitInspection?.marketplace ? (
                <div style={{ display: 'grid', gap: 6 }}>
                  <span>{uiText('components.marketplace.detected.choose.the.plugin.9c3daf')}</span>
                  <select
                    className="lk-select lk-control-compact"
                    aria-label="Marketplace plugin"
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
                </div>
              ) : null}
              <div>
                {activeInspection.components.map((component) => (
                  <div key={component.ref}>
                    <code>{component.namespace}</code> · {component.kind} · {component.compatibility}
                  </div>
                ))}
              </div>
              {activeInspection.diagnostics.map((diagnostic) => (
                <div key={`${diagnostic.code}-${diagnostic.message}`} role={diagnostic.severity === 'error' ? 'alert' : undefined}>
                  {diagnostic.severity}: {diagnostic.message}
                </div>
              ))}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <select
                  className="lk-select lk-control-compact"
                  aria-label={uiText('console.installation.scope.802827')}
                  value={scope}
                  onChange={(event) => setScope(event.target.value as typeof scope)}
                >
                  <option value="personal">{uiText('components.personal.ac82b6')}</option>
                  <option value="project">{uiText('console.project.a29580')}</option>
                </select>
                {scope === 'project' ? (
                  <select
                    className="lk-select lk-control-compact"
                    aria-label="Project"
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
              </div>
            </div>
          ) : null}
        </article>
        {plugins.isLoading ? <p>{uiText('console.loading.plugins.f84c13')}</p> : null}
        {plugins.data?.length === 0 ? <p>{uiText('console.no.imported.plugins.1035a5')}</p> : null}
        {plugins.data?.map((plugin) => (
          <article key={plugin.id} style={panelStyle}>
            <header style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'start' }}>
              <div>
                <strong>{plugin.name}</strong>
                <div style={mutedStyle}>
                  {plugin.format} · {plugin.version} · {plugin.digest.slice(0, 12)} · {plugin.scope} · {plugin.status}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Button type="button" onClick={() => setExpandedPluginId(expandedPluginId === plugin.id ? null : plugin.id)}>
                  {expandedPluginId === plugin.id ? uiText('console.close.versions.9871a5') : uiText('chat.versions.0529ad')}
                </Button>
                {plugin.trusted ? (
                  <Button type="button" disabled={isPluginPending(plugin.id)} onClick={() => trust.mutate({ pluginId: plugin.id, trusted: false })}>
                    {uiText('console.disable.79db9f')}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={() => trust.mutate({ pluginId: plugin.id, trusted: true })}
                    disabled={isPluginPending(plugin.id) || plugin.secrets.some((secret) => !secret.configured)}
                  >
                    {uiText('console.reviewed.activate.d433e8')}
                  </Button>
                )}
                <Button
                  type="button"
                  disabled={isPluginPending(plugin.id)}
                  onClick={() => setPendingRemoval({ id: plugin.id, name: plugin.name, components: plugin.components.length })}
                >
                  {uiText('components.remove.plugin.460001')}
                </Button>
              </div>
            </header>
            {isPluginPending(plugin.id) ? <p role="status">{uiText('console.applying.change.14899e')}</p> : null}
            {actionErrors[plugin.id] ? <p role="alert">{actionErrors[plugin.id]}</p> : null}
            {plugin.degradedReason ? <p role="alert">{plugin.degradedReason}</p> : null}
            {plugin.pendingVersionId ? <p>{uiText('console.an.imported.version.awaits.review.open.versions.to.inspect.96534b')}</p> : null}
            <div>
              {plugin.components.map((component) => (
                <div key={component.id} style={{ fontSize: 13 }}>
                  <code>{component.namespace}</code> · {component.kind} · {component.compatibility}
                  {component.requiredSecrets.length ? ` · secrets: ${component.requiredSecrets.join(', ')}` : ''}
                </div>
              ))}
            </div>
            {plugin.secrets.map((secret) => {
              const key = `${plugin.id}:${secret.name}`;
              return (
                <div key={secret.name} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <code>{secret.name}</code>
                  <span style={mutedStyle}>{secret.configured ? uiText('components.configured.c94bb0') : uiText('console.pending.76603d')}</span>
                  <input
                    style={inputStyle}
                    type="password"
                    aria-label={`Secret ${secret.name}`}
                    value={secretValues[key] ?? ''}
                    onChange={(event) => setSecretValues((current) => ({ ...current, [key]: event.target.value }))}
                    placeholder={uiText('components.local.value.a717c6')}
                  />
                  <Button
                    type="button"
                    disabled={isPluginPending(plugin.id) || !secretValues[key]}
                    onClick={() => secretValues[key] && setSecret.mutate({ pluginId: plugin.id, name: secret.name, value: secretValues[key] })}
                  >
                    {uiText('chat.save.93bf2d')}
                  </Button>
                  {secret.configured ? (
                    <Button type="button" disabled={isPluginPending(plugin.id)} onClick={() => deleteSecret.mutate({ pluginId: plugin.id, name: secret.name })}>
                      {uiText('chat.remove.4bd4ea')}
                    </Button>
                  ) : null}
                </div>
              );
            })}
            {expandedPluginId === plugin.id ? (
              <div style={{ display: 'grid', gap: 6 }}>
                <strong>{uiText('chat.versions.0529ad')}</strong>
                {versions.data?.map((version) => (
                  <div key={version.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span>
                      {version.version} · {version.digest.slice(0, 12)} · {version.provenance}
                    </span>
                    {version.id !== plugin.activeVersionId ? (
                      <Button
                        type="button"
                        disabled={isPluginPending(plugin.id)}
                        onClick={() => activate.mutate({ pluginId: plugin.id, versionId: version.id })}
                      >
                        {uiText('console.review.and.activate.e29034')}
                      </Button>
                    ) : (
                      <span>{uiText('components.active.1b9e54')}</span>
                    )}
                  </div>
                ))}
              </div>
            ) : null}
            {plugin.diagnostics.map((diagnostic) => (
              <p key={`${diagnostic.code}-${diagnostic.message}`} role={diagnostic.severity === 'error' ? 'alert' : undefined}>
                {diagnostic.severity}: {diagnostic.message}
              </p>
            ))}
          </article>
        ))}
      </section>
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

const panelStyle = { border: '1px solid var(--lk-border)', borderRadius: 8, padding: 14, display: 'grid', gap: 12 } as const;
const mutedStyle = { color: 'var(--lk-fg-2)', fontSize: 12 } as const;
const labelStyle = { fontSize: 12, color: 'var(--lk-fg-2)' } as const;
