import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' };
const embeddedRootStyle: CSSProperties = { ...rootStyle, width: '100%' };
const bodyStyle: CSSProperties = { flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' };
const contentStyle: CSSProperties = {
  padding: '20px clamp(16px, 4vw, 28px)',
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
  minWidth: 0,
  maxWidth: 820,
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};
const tabSectionsCss = `
.lk-console-tab-sections > * {
  flex-shrink: 0;
  min-width: 0;
}
`;
const createSectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
};
const listSectionStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 10 };
const formStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
  gap: 10,
};
const fieldStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 };
const labelStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 650 };
const helpStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4, overflowWrap: 'anywhere' };
const rowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) minmax(260px, 340px)',
  gap: 12,
  padding: 12,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg)',
  minWidth: 0,
};
const titleStyle: CSSProperties = { fontSize: 13, fontWeight: 750, color: 'var(--lk-fg)', overflowWrap: 'anywhere' };
const metaStyle: CSSProperties = { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6, fontSize: 11, color: 'var(--lk-fg-3)' };
const chipStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 999,
  padding: '3px 7px',
  background: 'var(--lk-bg-2)',
  maxWidth: '100%',
  overflowWrap: 'anywhere',
};
const actionsStyle: CSSProperties = { display: 'grid', gap: 8, minWidth: 0 };
const refreshSettingsStyle: CSSProperties = {
  gridColumn: '1 / -1',
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  padding: 12,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
};
const actionRowStyle: CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 6, alignItems: 'center' };
const previewStyle: CSSProperties = {
  width: '100%',
  aspectRatio: '16 / 10',
  objectFit: 'contain',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
};
const snapshotStyle: CSSProperties = {
  maxHeight: 160,
  overflow: 'auto',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: 8,
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg-2)',
  fontSize: 11,
  whiteSpace: 'pre-wrap',
};

type Scope = 'user' | 'project' | 'agency' | 'agent';
type Target = 'local' | 'remote' | 'auto-connect' | 'cdp';

type BrowseSessionRecord = {
  id: string;
  name: string;
  cliSessionName: string;
  scope: Scope;
  projectId: string | null;
  agencyId: string | null;
  agentId: string | null;
  target: Target;
  headless: boolean;
  defaultForScope: boolean;
  status: 'created' | 'starting' | 'active' | 'stopped' | 'error' | 'expired';
  lastUrl: string | null;
  refreshEnabled: boolean;
  refreshIntervalMinutes: number;
  refreshUrl: string | null;
  lastRefreshAt: Date | null;
  metadata: { lastTitle?: string | null; lastSnapshot?: string | null; refreshError?: string | null } | null;
};

type LookupRecord = { id: string; name: string };
type ProjectRecord = { id: string; name: string };

function formatDate(value: Date | string | null | undefined) {
  if (!value) return 'nunca';
  return new Date(value).toLocaleString();
}

const SCOPE_LABELS: Record<Scope, string> = {
  user: 'Usuário (global)',
  project: 'Projeto',
  agency: 'Agência',
  agent: 'Agente',
};

const SCOPE_HELP: Record<Scope, string> = {
  user: 'Disponível em qualquer projeto deste usuário.',
  project: 'Vinculada a um projeto específico.',
  agency: 'Vinculada a uma agência específica.',
  agent: 'Vinculada a um agente específico.',
};

const TARGET_LABELS: Record<Target, string> = {
  local: 'Local (Electron)',
  remote: 'Remoto',
  'auto-connect': 'Auto-connect',
  cdp: 'CDP externo',
};

const TARGET_HELP: Record<Target, string> = {
  local: 'Abre um navegador controlado pelo app Lilka nesta máquina.',
  remote: 'Conecta a um navegador remoto gerenciado pelo servidor.',
  'auto-connect': 'Tenta local primeiro; usa remoto se indisponível.',
  cdp: 'Conecta via Chrome DevTools Protocol a uma instância existente.',
};

const STATUS_LABELS: Record<BrowseSessionRecord['status'], string> = {
  created: 'Criada',
  starting: 'Iniciando',
  active: 'Ativa',
  stopped: 'Parada',
  error: 'Erro',
  expired: 'Expirada',
};

const STATUS_TONES: Record<BrowseSessionRecord['status'], 'info' | 'success' | 'warning' | 'error'> = {
  created: 'info',
  starting: 'info',
  active: 'success',
  stopped: 'warning',
  error: 'error',
  expired: 'warning',
};

export function isValidBrowserRefreshInterval(value: string): boolean {
  const interval = Number(value);
  return Number.isInteger(interval) && interval >= 1 && interval <= 1440;
}

export function resolveBrowserRefreshInterval(value: string): number {
  return isValidBrowserRefreshInterval(value) ? Number(value) : 30;
}

export interface BrowserSessionsViewProps {
  embedded?: boolean;
  projectId?: string;
  projectName?: string;
}

export function BrowserSessionsView({ embedded = false, projectId, projectName }: BrowserSessionsViewProps) {
  const utils = trpc.useUtils();
  const sessionsQuery = trpc.browseSessionRouter.queryBrowseSessions.useQuery();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery();
  const createSession = trpc.browseSessionRouter.createBrowseSession.useMutation({
    onSuccess: () => utils.browseSessionRouter.queryBrowseSessions.invalidate(),
  });
  const updateSession = trpc.browseSessionRouter.updateBrowseSession.useMutation({
    onSuccess: () => utils.browseSessionRouter.queryBrowseSessions.invalidate(),
  });
  const stopSession = trpc.browseSessionRouter.stopBrowseSession.useMutation({
    onSuccess: () => utils.browseSessionRouter.queryBrowseSessions.invalidate(),
  });
  const openLogin = trpc.browseSessionRouter.openBrowseLoginWindow.useMutation({
    onSuccess: () => utils.browseSessionRouter.queryBrowseSessions.invalidate(),
  });
  const testSession = trpc.browseSessionRouter.testBrowseSession.useMutation({
    onSuccess: () => utils.browseSessionRouter.queryBrowseSessions.invalidate(),
  });

  const [name, setName] = useState('');
  const [scope, setScope] = useState<Scope>(embedded && projectId ? 'project' : 'user');
  const [scopeId, setScopeId] = useState(embedded && projectId ? projectId : '');
  const [target, setTarget] = useState<Target>('local');
  const [headless, setHeadless] = useState(true);
  const [defaultForScope, setDefaultForScope] = useState(true);
  const [refreshEnabled, setRefreshEnabled] = useState(false);
  const [refreshIntervalMinutes, setRefreshIntervalMinutes] = useState('30');
  const [refreshUrl, setRefreshUrl] = useState('');
  const [cdp, setCdp] = useState('');
  const [loginUrls, setLoginUrls] = useState<Record<string, string>>({});
  const [testUrls, setTestUrls] = useState<Record<string, string>>({});
  const [testResultById, setTestResultById] = useState<
    Record<string, { snapshot?: string | null; screenshot?: { mimeType: string; data: string } | null; error?: string | null }>
  >({});

  const sessions = (sessionsQuery.data ?? []) as BrowseSessionRecord[];
  const agents = (agentsQuery.data ?? []) as LookupRecord[];
  const agencies = (agenciesQuery.data ?? []) as LookupRecord[];
  const projects = (projectsQuery.data ?? []) as ProjectRecord[];
  const scopeOptions = useMemo(() => {
    if (scope === 'agent') return agents;
    if (scope === 'agency') return agencies;
    if (scope === 'project') return projects;
    return [];
  }, [scope, agents, agencies, projects]);
  const validInterval = isValidBrowserRefreshInterval(refreshIntervalMinutes);
  const canCreate =
    !createSession.isPending &&
    name.trim().length > 0 &&
    (!refreshEnabled || validInterval) &&
    (scope === 'user' || scopeId.length > 0) &&
    (target !== 'cdp' || cdp.trim().length > 0);

  const reset = () => {
    setName('');
    setScope(embedded && projectId ? 'project' : 'user');
    setScopeId(embedded && projectId ? projectId : '');
    setTarget('local');
    setHeadless(true);
    setDefaultForScope(true);
    setRefreshEnabled(false);
    setRefreshIntervalMinutes('30');
    setRefreshUrl('');
    setCdp('');
  };

  const submit = () => {
    if (!canCreate) return;
    createSession.mutate(
      {
        name: name.trim(),
        scope,
        projectId: scope === 'project' ? scopeId : null,
        agencyId: scope === 'agency' ? scopeId : null,
        agentId: scope === 'agent' ? scopeId : null,
        target,
        headless,
        defaultForScope,
        refreshEnabled,
        refreshIntervalMinutes: resolveBrowserRefreshInterval(refreshIntervalMinutes),
        refreshUrl: refreshUrl.trim() || null,
        cdp: target === 'cdp' ? cdp.trim() : null,
      },
      { onSuccess: reset },
    );
  };

  const ownerLabel = (session: BrowseSessionRecord) => {
    const source = session.scope === 'agent' ? agents : session.scope === 'agency' ? agencies : session.scope === 'project' ? projects : [];
    const id = session.agentId ?? session.agencyId ?? session.projectId;
    return source.find((item) => item.id === id)?.name ?? SCOPE_LABELS[session.scope];
  };

  const isSessionPending = (sessionId: string) =>
    (updateSession.isPending && updateSession.variables?.id === sessionId) ||
    (stopSession.isPending && stopSession.variables?.id === sessionId) ||
    (openLogin.isPending && openLogin.variables?.id === sessionId) ||
    (testSession.isPending && testSession.variables?.id === sessionId);

  const sortedSessions = useMemo(() => {
    if (!embedded || !projectId) return sessions;
    return [...sessions].sort((left, right) => {
      const leftProject = left.scope === 'project' && left.projectId === projectId ? 0 : 1;
      const rightProject = right.scope === 'project' && right.projectId === projectId ? 0 : 1;
      return leftProject - rightProject;
    });
  }, [embedded, projectId, sessions]);

  return (
    <section style={embedded ? embeddedRootStyle : rootStyle} aria-label="Sessões Browser">
      {!embedded ? <TopBar icon="Web" title="Sessões Browser" subtitle="Sessões persistidas para automação via browse CLI." /> : null}
      <div style={bodyStyle}>
        <div className="lk-console-tab-sections" style={contentStyle}>
          <style>{tabSectionsCss}</style>

          <CollapsibleCard
            defaultExpanded
            title="Nova sessão"
            subtitle={
              embedded && projectName
                ? `Crie uma sessão vinculada a ${projectName} ou escolha outro escopo.`
                : 'Configure e salve uma nova sessão de navegador para uso via CLI.'
            }
          >
            <div style={createSectionStyle}>
              <div style={formStyle}>
                <label style={fieldStyle}>
                  <span style={labelStyle}>Nome</span>
                  <input value={name} onChange={(event) => setName(event.target.value)} style={inputStyle} placeholder="Gmail principal" />
                </label>
                <label style={fieldStyle}>
                  <span style={labelStyle}>Escopo</span>
                  <select
                    value={scope}
                    onChange={(event) => {
                      setScope(event.target.value as Scope);
                      setScopeId(event.target.value === 'project' && embedded && projectId ? projectId : '');
                    }}
                    style={inputStyle}
                  >
                    <option value="user">{SCOPE_LABELS.user}</option>
                    <option value="project">{SCOPE_LABELS.project}</option>
                    <option value="agency">{SCOPE_LABELS.agency}</option>
                    <option value="agent">{SCOPE_LABELS.agent}</option>
                  </select>
                  <span style={helpStyle}>{SCOPE_HELP[scope]}</span>
                </label>
                {scope !== 'user' && (
                  <label style={fieldStyle}>
                    <span style={labelStyle}>Dono</span>
                    <select value={scopeId} onChange={(event) => setScopeId(event.target.value)} style={inputStyle}>
                      <option value="">Selecione</option>
                      {scopeOptions.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label style={fieldStyle}>
                  <span style={labelStyle}>Target</span>
                  <select value={target} onChange={(event) => setTarget(event.target.value as Target)} style={inputStyle}>
                    <option value="local">{TARGET_LABELS.local}</option>
                    <option value="remote">{TARGET_LABELS.remote}</option>
                    <option value="auto-connect">{TARGET_LABELS['auto-connect']}</option>
                    <option value="cdp">{TARGET_LABELS.cdp}</option>
                  </select>
                  <span style={helpStyle}>{TARGET_HELP[target]}</span>
                </label>
                {target === 'cdp' && (
                  <label style={fieldStyle}>
                    <span style={labelStyle}>CDP</span>
                    <input value={cdp} onChange={(event) => setCdp(event.target.value)} style={inputStyle} placeholder="9222 ou ws://..." />
                  </label>
                )}
                <div style={refreshSettingsStyle}>
                  <label style={{ ...fieldStyle, flexDirection: 'row', alignItems: 'center' }}>
                    <input
                      type="checkbox"
                      checked={refreshEnabled}
                      onChange={(event) => setRefreshEnabled(event.target.checked)}
                      aria-describedby="browser-refresh-description"
                    />
                    <span style={labelStyle}>Atualizar sessão automaticamente</span>
                  </label>
                  <span id="browser-refresh-description" style={helpStyle}>
                    Quando ativo, Lilka acessa esta sessão periodicamente. Sessões paradas não são atualizadas.
                  </span>
                  {refreshEnabled ? (
                    <div style={formStyle}>
                      <label style={fieldStyle}>
                        <span style={labelStyle}>Intervalo</span>
                        <input
                          value={refreshIntervalMinutes}
                          onChange={(event) => setRefreshIntervalMinutes(event.target.value)}
                          style={inputStyle}
                          inputMode="numeric"
                          type="number"
                          min={1}
                          max={1440}
                          aria-invalid={!validInterval}
                          aria-describedby={validInterval ? 'browser-refresh-interval-help' : 'browser-refresh-interval-help browser-refresh-interval-error'}
                        />
                        <span id="browser-refresh-interval-help" style={helpStyle}>
                          Entre 1 e 1440 minutos.
                        </span>
                        {!validInterval ? (
                          <span id="browser-refresh-interval-error" role="alert" style={{ ...helpStyle, color: 'var(--lk-err)' }}>
                            Informe um número inteiro entre 1 e 1440.
                          </span>
                        ) : null}
                      </label>
                      <label style={fieldStyle}>
                        <span style={labelStyle}>URL de atualização (opcional)</span>
                        <input
                          value={refreshUrl}
                          onChange={(event) => setRefreshUrl(event.target.value)}
                          style={inputStyle}
                          placeholder="https://mail.google.com"
                        />
                      </label>
                    </div>
                  ) : null}
                </div>
                <label style={{ ...fieldStyle, flexDirection: 'row', alignItems: 'center' }}>
                  <input type="checkbox" checked={headless} onChange={(event) => setHeadless(event.target.checked)} />
                  <span style={labelStyle}>Headless por padrão</span>
                </label>
                <label style={{ ...fieldStyle, flexDirection: 'row', alignItems: 'center' }}>
                  <input type="checkbox" checked={defaultForScope} onChange={(event) => setDefaultForScope(event.target.checked)} />
                  <span style={labelStyle}>Padrão do escopo</span>
                </label>
                <div style={{ display: 'flex', alignItems: 'end', justifyContent: 'flex-end' }}>
                  <Button type="button" variant="primary" onClick={submit} disabled={!canCreate}>
                    {createSession.isPending ? 'Criando…' : 'Criar sessão'}
                  </Button>
                </div>
              </div>
            </div>
          </CollapsibleCard>

          {createSession.isPending ? (
            <InlineStatus tone="info" compact>
              Salvando nova sessão…
            </InlineStatus>
          ) : null}

          {(createSession.error || openLogin.error || testSession.error || stopSession.error || updateSession.error) && (
            <InlineStatus tone="error">
              {(createSession.error ?? openLogin.error ?? testSession.error ?? stopSession.error ?? updateSession.error)?.message}
            </InlineStatus>
          )}

          {sessionsQuery.isLoading ? (
            <InlineStatus icon="Refresh">Carregando sessões.</InlineStatus>
          ) : sortedSessions.length === 0 ? (
            <EmptyState icon="Web" title="Nenhuma sessão" description="Crie uma sessão para habilitar automação de navegador via CLI." density="panel" />
          ) : (
            <CollapsibleCard
              defaultExpanded={false}
              title={`Sessões salvas (${sortedSessions.length})`}
              subtitle={
                embedded && projectName
                  ? 'Sessões deste projeto aparecem primeiro. Sessões globais do usuário também ficam disponíveis.'
                  : 'Sessões persistidas prontas para automação via browse CLI.'
              }
            >
              <div style={listSectionStyle}>
                {sortedSessions.map((session) => {
                  const testResult = testResultById[session.id];
                  const pending = isSessionPending(session.id);
                  const isCurrentProject = embedded && projectId && session.scope === 'project' && session.projectId === projectId;
                  return (
                    <article key={session.id} style={{ ...rowStyle, opacity: pending ? 0.72 : 1 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <div style={titleStyle}>{session.name}</div>
                          {pending ? <span style={chipStyle}>Salvando…</span> : null}
                        </div>
                        <div style={metaStyle}>
                          <InlineStatus tone={STATUS_TONES[session.status]} compact style={{ padding: '2px 8px', fontSize: 11 }}>
                            {STATUS_LABELS[session.status]}
                          </InlineStatus>
                          <span style={chipStyle} title={`${SCOPE_LABELS[session.scope]}: ${ownerLabel(session)}`}>
                            {SCOPE_LABELS[session.scope]}: {ownerLabel(session)}
                          </span>
                          {isCurrentProject ? <span style={chipStyle}>Este projeto</span> : null}
                          <span style={chipStyle} title={TARGET_HELP[session.target]}>
                            {TARGET_LABELS[session.target]}
                          </span>
                          <span style={chipStyle}>{session.headless ? 'headless' : 'headed'}</span>
                          {session.defaultForScope && <span style={chipStyle}>padrão</span>}
                          <span style={chipStyle}>
                            {session.refreshEnabled ? `Automático ativo · ${session.refreshIntervalMinutes} min` : 'Automático pausado'}
                          </span>
                        </div>
                        <div style={{ ...helpStyle, marginTop: 8 }}>
                          CLI: <code>{session.cliSessionName}</code>
                        </div>
                        <div style={{ ...helpStyle, marginTop: 4 }}>URL: {session.lastUrl ?? 'sem URL'}</div>
                        <div style={{ ...helpStyle, marginTop: 4 }}>Último refresh: {formatDate(session.lastRefreshAt)}</div>
                        {session.metadata?.lastTitle && <div style={{ ...helpStyle, marginTop: 4 }}>Título: {session.metadata.lastTitle}</div>}
                        {(testResult?.error || session.metadata?.refreshError) && (
                          <InlineStatus tone="error">{testResult?.error ?? session.metadata?.refreshError}</InlineStatus>
                        )}
                        {testResult?.snapshot && <pre style={snapshotStyle}>{testResult.snapshot}</pre>}
                      </div>
                      <div style={actionsStyle}>
                        <div style={actionRowStyle}>
                          <input
                            value={loginUrls[session.id] ?? session.refreshUrl ?? session.lastUrl ?? ''}
                            onChange={(event) => setLoginUrls((current) => ({ ...current, [session.id]: event.target.value }))}
                            style={inputStyle}
                            placeholder="URL de login"
                          />
                          <Button
                            type="button"
                            variant="default"
                            size="sm"
                            disabled={openLogin.isPending || !(loginUrls[session.id] ?? session.refreshUrl ?? session.lastUrl)}
                            onClick={() =>
                              openLogin.mutate({
                                id: session.id,
                                url: (loginUrls[session.id] ?? session.refreshUrl ?? session.lastUrl ?? '').trim(),
                                wait: 'domcontentloaded',
                              })
                            }
                          >
                            Abrir login
                          </Button>
                        </div>
                        <div style={actionRowStyle}>
                          <input
                            value={testUrls[session.id] ?? ''}
                            onChange={(event) => setTestUrls((current) => ({ ...current, [session.id]: event.target.value }))}
                            style={inputStyle}
                            placeholder="URL de teste"
                          />
                          <Button
                            type="button"
                            variant="default"
                            size="sm"
                            disabled={testSession.isPending}
                            onClick={() =>
                              testSession.mutate(
                                { id: session.id, url: testUrls[session.id]?.trim() || undefined, includeScreenshot: true },
                                {
                                  onSuccess: (result) =>
                                    setTestResultById((current) => ({
                                      ...current,
                                      [session.id]: { snapshot: result.snapshot, screenshot: result.screenshot, error: result.error },
                                    })),
                                },
                              )
                            }
                          >
                            Testar
                          </Button>
                        </div>
                        <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => updateSession.mutate({ id: session.id, refreshEnabled: !session.refreshEnabled })}
                            disabled={updateSession.isPending}
                          >
                            {session.refreshEnabled ? 'Pausar refresh' : 'Ativar refresh'}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => stopSession.mutate({ id: session.id })}
                            disabled={stopSession.isPending}
                          >
                            Parar
                          </Button>
                        </div>
                        {testResult?.screenshot && (
                          <img style={previewStyle} src={`data:${testResult.screenshot.mimeType};base64,${testResult.screenshot.data}`} alt="" />
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </CollapsibleCard>
          )}
        </div>
      </div>
    </section>
  );
}
