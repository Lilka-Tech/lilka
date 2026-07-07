import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' };
const embeddedRootStyle: CSSProperties = { ...rootStyle, width: '100%' };
const bodyStyle: CSSProperties = { flex: 1, minHeight: 0, overflowY: 'auto', padding: 16, display: 'grid', gap: 12 };
const formStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
  gap: 10,
  padding: 12,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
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
  maxWidth: 260,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};
const actionsStyle: CSSProperties = { display: 'grid', gap: 8, minWidth: 0 };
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

export interface BrowserSessionsViewProps {
  embedded?: boolean;
}

export function BrowserSessionsView({ embedded = false }: BrowserSessionsViewProps) {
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
  const [scope, setScope] = useState<Scope>('user');
  const [scopeId, setScopeId] = useState('');
  const [target, setTarget] = useState<Target>('local');
  const [headless, setHeadless] = useState(true);
  const [defaultForScope, setDefaultForScope] = useState(true);
  const [refreshEnabled, setRefreshEnabled] = useState(true);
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
  const interval = Number(refreshIntervalMinutes);
  const validInterval = Number.isInteger(interval) && interval >= 1 && interval <= 1440;
  const canCreate =
    !createSession.isPending &&
    name.trim().length > 0 &&
    validInterval &&
    (scope === 'user' || scopeId.length > 0) &&
    (target !== 'cdp' || cdp.trim().length > 0);

  const reset = () => {
    setName('');
    setScope('user');
    setScopeId('');
    setTarget('local');
    setHeadless(true);
    setDefaultForScope(true);
    setRefreshEnabled(true);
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
        refreshIntervalMinutes: interval,
        refreshUrl: refreshUrl.trim() || null,
        cdp: target === 'cdp' ? cdp.trim() : null,
      },
      { onSuccess: reset },
    );
  };

  const ownerLabel = (session: BrowseSessionRecord) => {
    const source = session.scope === 'agent' ? agents : session.scope === 'agency' ? agencies : session.scope === 'project' ? projects : [];
    const id = session.agentId ?? session.agencyId ?? session.projectId;
    return source.find((item) => item.id === id)?.name ?? session.scope;
  };

  return (
    <section style={embedded ? embeddedRootStyle : rootStyle} aria-label="Sessões Browser">
      {!embedded ? <TopBar icon="Web" title="Sessões Browser" subtitle="Sessões persistidas para automação via browse CLI." /> : null}
      <div style={bodyStyle}>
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
                setScopeId('');
              }}
              style={inputStyle}
            >
              <option value="user">Usuário</option>
              <option value="project">Projeto</option>
              <option value="agency">Agência</option>
              <option value="agent">Agente</option>
            </select>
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
              <option value="local">Local</option>
              <option value="remote">Remote</option>
              <option value="auto-connect">Auto-connect</option>
              <option value="cdp">CDP</option>
            </select>
          </label>
          {target === 'cdp' && (
            <label style={fieldStyle}>
              <span style={labelStyle}>CDP</span>
              <input value={cdp} onChange={(event) => setCdp(event.target.value)} style={inputStyle} placeholder="9222 ou ws://..." />
            </label>
          )}
          <label style={fieldStyle}>
            <span style={labelStyle}>Refresh</span>
            <input
              value={refreshIntervalMinutes}
              onChange={(event) => setRefreshIntervalMinutes(event.target.value)}
              style={inputStyle}
              inputMode="numeric"
              type="number"
              min={1}
              max={1440}
              aria-invalid={refreshIntervalMinutes.length > 0 && !validInterval}
            />
            <span style={helpStyle}>Intervalo em minutos.</span>
          </label>
          <label style={{ ...fieldStyle, gridColumn: '1 / -1' }}>
            <span style={labelStyle}>URL de refresh</span>
            <input value={refreshUrl} onChange={(event) => setRefreshUrl(event.target.value)} style={inputStyle} placeholder="https://mail.google.com" />
          </label>
          <label style={{ ...fieldStyle, flexDirection: 'row', alignItems: 'center' }}>
            <input type="checkbox" checked={headless} onChange={(event) => setHeadless(event.target.checked)} />
            <span style={labelStyle}>Headless por padrão</span>
          </label>
          <label style={{ ...fieldStyle, flexDirection: 'row', alignItems: 'center' }}>
            <input type="checkbox" checked={defaultForScope} onChange={(event) => setDefaultForScope(event.target.checked)} />
            <span style={labelStyle}>Padrão do escopo</span>
          </label>
          <label style={{ ...fieldStyle, flexDirection: 'row', alignItems: 'center' }}>
            <input type="checkbox" checked={refreshEnabled} onChange={(event) => setRefreshEnabled(event.target.checked)} />
            <span style={labelStyle}>Refresh ativo</span>
          </label>
          <div style={{ display: 'flex', alignItems: 'end', justifyContent: 'flex-end' }}>
            <Button type="button" variant="primary" onClick={submit} disabled={!canCreate}>
              Criar sessão
            </Button>
          </div>
        </div>

        {(createSession.error || openLogin.error || testSession.error || stopSession.error || updateSession.error) && (
          <InlineStatus tone="error">
            {(createSession.error ?? openLogin.error ?? testSession.error ?? stopSession.error ?? updateSession.error)?.message}
          </InlineStatus>
        )}

        {sessionsQuery.isLoading ? (
          <InlineStatus icon="Refresh">Carregando sessões.</InlineStatus>
        ) : sessions.length === 0 ? (
          <EmptyState icon="Web" title="Nenhuma sessão" description="Crie uma sessão para habilitar automação de navegador via CLI." density="panel" />
        ) : (
          sessions.map((session) => {
            const testResult = testResultById[session.id];
            return (
              <article key={session.id} style={rowStyle}>
                <div style={{ minWidth: 0 }}>
                  <div style={titleStyle}>{session.name}</div>
                  <div style={metaStyle}>
                    <span style={chipStyle}>{session.status}</span>
                    <span style={chipStyle}>
                      {session.scope}: {ownerLabel(session)}
                    </span>
                    <span style={chipStyle}>{session.target}</span>
                    <span style={chipStyle}>{session.headless ? 'headless' : 'headed'}</span>
                    {session.defaultForScope && <span style={chipStyle}>padrão</span>}
                    {session.refreshEnabled && <span style={chipStyle}>refresh {session.refreshIntervalMinutes}m</span>}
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
                    <Button type="button" variant="ghost" size="sm" onClick={() => stopSession.mutate({ id: session.id })} disabled={stopSession.isPending}>
                      Parar
                    </Button>
                  </div>
                  {testResult?.screenshot && (
                    <img style={previewStyle} src={`data:${testResult.screenshot.mimeType};base64,${testResult.screenshot.data}`} alt="" />
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
