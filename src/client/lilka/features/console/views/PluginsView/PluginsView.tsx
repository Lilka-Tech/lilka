import { useState } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { trpc } from '@/client/lilka/service';

export function PluginsView() {
  const [sourcePath, setSourcePath] = useState('');
  const [format, setFormat] = useState<'codex' | 'claude' | ''>('');
  const [scope, setScope] = useState<'personal' | 'project'>('personal');
  const [projectId, setProjectId] = useState('');
  const [secretValues, setSecretValues] = useState<Record<string, string>>({});
  const [expandedPluginId, setExpandedPluginId] = useState<string | null>(null);
  const plugins = trpc.pluginRouter.listPlugins.useQuery();
  const projects = trpc.projectRouter.queryProjects.useQuery();
  const versions = trpc.pluginRouter.listPluginVersions.useQuery(
    { pluginId: expandedPluginId ?? '00000000-0000-0000-0000-000000000000' },
    { enabled: Boolean(expandedPluginId) },
  );
  const utils = trpc.useUtils();
  const refresh = async () => utils.pluginRouter.listPlugins.invalidate();
  const inspect = trpc.pluginRouter.inspectPlugin.useMutation();
  const importPlugin = trpc.pluginRouter.importPlugin.useMutation({
    onSuccess: async () => {
      inspect.reset();
      await refresh();
    },
  });
  const trust = trpc.pluginRouter.setPluginTrust.useMutation({ onSuccess: refresh });
  const activate = trpc.pluginRouter.activatePluginVersion.useMutation({
    onSuccess: async () => {
      await refresh();
      await utils.pluginRouter.listPluginVersions.invalidate();
    },
  });
  const setSecret = trpc.pluginRouter.setPluginSecret.useMutation({ onSuccess: refresh });
  const deleteSecret = trpc.pluginRouter.deletePluginSecret.useMutation({ onSuccess: refresh });
  const remove = trpc.pluginRouter.removePlugin.useMutation({ onSuccess: refresh });
  const chooseSource = async () => {
    const selected = await window.electronAPI?.selectPluginSource?.();
    if (selected) {
      setSourcePath(selected);
      inspect.reset();
    }
  };
  const inspectSource = () => sourcePath.trim() && inspect.mutate({ sourcePath: sourcePath.trim(), format: format || undefined });
  const install = () =>
    importPlugin.mutate({ sourcePath: sourcePath.trim(), format: format || undefined, scope, projectId: scope === 'project' ? projectId : undefined });

  return (
    <ContentShell
      breadcrumbs={['Console', 'Plugins']}
      title="Plugins"
      description="Importe pacotes nativos do Codex e Claude. Nada executa antes da revisão de confiança."
      icon="Box"
    >
      <section style={{ display: 'grid', gap: 16, maxWidth: 1040 }}>
        <article style={panelStyle}>
          <strong>Importar plugin</strong>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              aria-label="Plugin path"
              value={sourcePath}
              onChange={(event) => {
                setSourcePath(event.target.value);
                inspect.reset();
              }}
              placeholder="Pasta ou arquivo .zip"
              style={{ flex: '1 1 420px' }}
            />
            <button type="button" onClick={chooseSource} disabled={!window.electronAPI?.selectPluginSource}>
              Selecionar…
            </button>
            <select
              aria-label="Plugin format"
              value={format}
              onChange={(event) => {
                setFormat(event.target.value as typeof format);
                inspect.reset();
              }}
            >
              <option value="">Detectar formato</option>
              <option value="codex">Codex</option>
              <option value="claude">Claude</option>
            </select>
            <button type="button" onClick={inspectSource} disabled={!sourcePath.trim() || inspect.isPending}>
              Inspecionar
            </button>
          </div>
          {inspect.error ? <p role="alert">{inspect.error.message}</p> : null}
          {inspect.data ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <div>
                <strong>{inspect.data.name}</strong> · {inspect.data.format} · {inspect.data.version} · {inspect.data.license ?? 'sem licença declarada'}
              </div>
              <div>
                {inspect.data.components.map((component) => (
                  <div key={component.ref}>
                    <code>{component.namespace}</code> · {component.kind} · {component.compatibility}
                  </div>
                ))}
              </div>
              {inspect.data.diagnostics.map((diagnostic, index) => (
                <div key={`${diagnostic.code}-${index}`} role={diagnostic.severity === 'error' ? 'alert' : undefined}>
                  {diagnostic.severity}: {diagnostic.message}
                </div>
              ))}
              <div style={{ display: 'flex', gap: 8 }}>
                <select value={scope} onChange={(event) => setScope(event.target.value as typeof scope)}>
                  <option value="personal">Pessoal</option>
                  <option value="project">Projeto</option>
                </select>
                {scope === 'project' ? (
                  <select aria-label="Project" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
                    <option value="">Selecione o projeto</option>
                    {projects.data?.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                ) : null}
                <button
                  type="button"
                  onClick={install}
                  disabled={importPlugin.isPending || inspect.data.diagnostics.some((item) => item.severity === 'error') || (scope === 'project' && !projectId)}
                >
                  Importar para revisão
                </button>
              </div>
            </div>
          ) : null}
        </article>
        {plugins.isLoading ? <p>Carregando plugins…</p> : null}
        {plugins.data?.length === 0 ? <p>Nenhum plugin importado.</p> : null}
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
                <button type="button" onClick={() => setExpandedPluginId(expandedPluginId === plugin.id ? null : plugin.id)}>
                  {expandedPluginId === plugin.id ? 'Fechar versões' : 'Versões'}
                </button>
                {plugin.trusted ? (
                  <button type="button" onClick={() => trust.mutate({ pluginId: plugin.id, trusted: false })}>
                    Desativar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => trust.mutate({ pluginId: plugin.id, trusted: true })}
                    disabled={plugin.secrets.some((secret) => !secret.configured)}
                  >
                    Revisado — ativar
                  </button>
                )}
                <button type="button" onClick={() => remove.mutate({ pluginId: plugin.id })}>
                  Remover
                </button>
              </div>
            </header>
            {plugin.degradedReason ? <p role="alert">{plugin.degradedReason}</p> : null}
            {plugin.pendingVersionId ? <p>Uma versão importada aguarda revisão. Veja-a em “Versões”.</p> : null}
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
                  <span style={mutedStyle}>{secret.configured ? 'configurado' : 'pendente'}</span>
                  <input
                    type="password"
                    aria-label={`Secret ${secret.name}`}
                    value={secretValues[key] ?? ''}
                    onChange={(event) => setSecretValues((current) => ({ ...current, [key]: event.target.value }))}
                    placeholder="valor local"
                  />
                  <button
                    type="button"
                    onClick={() => secretValues[key] && setSecret.mutate({ pluginId: plugin.id, name: secret.name, value: secretValues[key] })}
                  >
                    Salvar
                  </button>
                  {secret.configured ? (
                    <button type="button" onClick={() => deleteSecret.mutate({ pluginId: plugin.id, name: secret.name })}>
                      Remover
                    </button>
                  ) : null}
                </div>
              );
            })}
            {expandedPluginId === plugin.id ? (
              <div style={{ display: 'grid', gap: 6 }}>
                <strong>Versões</strong>
                {versions.data?.map((version) => (
                  <div key={version.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span>
                      {version.version} · {version.digest.slice(0, 12)} · {version.provenance}
                    </span>
                    {version.id !== plugin.activeVersionId ? (
                      <button type="button" onClick={() => activate.mutate({ pluginId: plugin.id, versionId: version.id })}>
                        Revisar e ativar
                      </button>
                    ) : (
                      <span>ativa</span>
                    )}
                  </div>
                ))}
              </div>
            ) : null}
            {plugin.diagnostics.map((diagnostic, index) => (
              <p key={`${diagnostic.code}-${index}`} role={diagnostic.severity === 'error' ? 'alert' : undefined}>
                {diagnostic.severity}: {diagnostic.message}
              </p>
            ))}
          </article>
        ))}
      </section>
    </ContentShell>
  );
}

const panelStyle = { border: '1px solid var(--lk-border)', borderRadius: 8, padding: 14, display: 'grid', gap: 12 } as const;
const mutedStyle = { color: 'var(--lk-fg-2)', fontSize: 12 } as const;
