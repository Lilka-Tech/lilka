import { NativeblocksError, NativeblocksFrame, NativeblocksLoading } from '@nativeblocks/nativeblocks-react';
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';

type CloudRun = {
  id: string;
  deploymentId: string;
  status: string;
  createdAt: string;
  terminalAt: string | null;
};

type CloudDeployment = {
  id: string;
  name: string;
  status: string;
};

type CloudTask = {
  id: string;
  projectId: string;
  agencyId: string;
  status: string;
  createdAt: string;
};

const TOKEN_KEY = 'lilka:coding-agents:token';
const TENANT_KEY = 'lilka:coding-agents:tenant';

function readStored(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function readLaunchParam(name: 'token' | 'tenant'): string {
  try {
    return new URLSearchParams(window.location.search).get(name) ?? '';
  } catch {
    return '';
  }
}

export function App() {
  const [token, setToken] = useState(() => readLaunchParam('token') || readStored(TOKEN_KEY));
  const [tenantId, setTenantId] = useState(() => readLaunchParam('tenant') || readStored(TENANT_KEY));
  const [draftToken, setDraftToken] = useState(token);
  const [draftTenant, setDraftTenant] = useState(tenantId);
  const [runs, setRuns] = useState<CloudRun[]>([]);
  const [deployments, setDeployments] = useState<CloudDeployment[]>([]);
  const [tasks, setTasks] = useState<CloudTask[]>([]);
  const [deploymentId, setDeploymentId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [prompt, setPrompt] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  const connected = Boolean(token && tenantId);

  useEffect(() => {
    if (!token || !tenantId) return;
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(TENANT_KEY, tenantId);
    const url = new URL(window.location.href);
    if (url.searchParams.has('token') || url.searchParams.has('tenant')) {
      url.searchParams.delete('token');
      url.searchParams.delete('tenant');
      window.history.replaceState({}, '', url.toString());
    }
  }, [tenantId, token]);

  const load = useCallback(async () => {
    if (!token || !tenantId) return;
    setStatus('loading');
    setError(null);
    try {
      const headers = { authorization: `Bearer ${token}`, 'x-lilka-tenant-id': tenantId };
      const [runsResponse, tasksResponse, deploymentsResponse] = await Promise.all([
        fetch('/v1/cloud/runs', { headers }),
        fetch('/v1/cloud/tasks', { headers }),
        fetch('/v1/cloud/deployments', { headers }),
      ]);
      if (!runsResponse.ok || !tasksResponse.ok || !deploymentsResponse.ok)
        throw new Error(`Request failed (${runsResponse.status}/${tasksResponse.status}/${deploymentsResponse.status})`);
      const runsBody = (await runsResponse.json()) as { runs?: CloudRun[] } | CloudRun[];
      const tasksBody = (await tasksResponse.json()) as { tasks?: CloudTask[] } | CloudTask[];
      const deploymentsBody = (await deploymentsResponse.json()) as { deployments?: CloudDeployment[] } | CloudDeployment[];
      setRuns(Array.isArray(runsBody) ? runsBody : (runsBody.runs ?? []));
      setTasks(Array.isArray(tasksBody) ? tasksBody : (tasksBody.tasks ?? []));
      setDeployments(Array.isArray(deploymentsBody) ? deploymentsBody : (deploymentsBody.deployments ?? []));
      setStatus('ready');
    } catch (cause) {
      setStatus('error');
      setError(cause instanceof Error ? cause.message : 'Could not load cloud runs');
    }
  }, [tenantId, token]);

  useEffect(() => {
    if (connected) void load();
  }, [connected, load]);

  const connect = (event: FormEvent) => {
    event.preventDefault();
    localStorage.setItem(TOKEN_KEY, draftToken.trim());
    localStorage.setItem(TENANT_KEY, draftTenant.trim());
    setToken(draftToken.trim());
    setTenantId(draftTenant.trim());
  };

  const disconnect = () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TENANT_KEY);
    setToken('');
    setTenantId('');
    setRuns([]);
    setTasks([]);
    setStatus('idle');
  };

  const createRun = async (event: FormEvent) => {
    event.preventDefault();
    setCreateError(null);
    try {
      const response = await fetch('/v1/cloud/runs', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'x-lilka-tenant-id': tenantId,
          'content-type': 'application/json',
          'idempotency-key': `ui:${crypto.randomUUID()}`,
        },
        body: JSON.stringify({ deploymentId, projectId, input: { prompt } }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { message?: string; error?: { message?: string } };
        throw new Error(body.error?.message ?? body.message ?? `Request failed (${response.status})`);
      }
      setPrompt('');
      await load();
    } catch (cause) {
      setCreateError(cause instanceof Error ? cause.message : 'Could not create run');
    }
  };

  const summary = useMemo(
    () => ({
      queued: runs.filter((run) => run.status === 'queued').length,
      running: runs.filter((run) => run.status === 'running').length,
      succeeded: runs.filter((run) => run.status === 'succeeded').length,
      failed: runs.filter((run) => run.status === 'failed' || run.status === 'timed_out').length,
    }),
    [runs],
  );

  if (!connected) {
    return (
      <main className="shell connect-shell">
        <section className="card connect-card">
          <p className="eyebrow">Lilka Cloud</p>
          <h1>Coding Agents</h1>
          <p className="muted">Connect with your Lilka organization token to see cloud runs and tasks.</p>
          <form onSubmit={connect} className="connect-form">
            <label>
              Access token
              <textarea value={draftToken} onChange={(event) => setDraftToken(event.target.value)} rows={4} placeholder="Paste a Lilka access token" />
            </label>
            <label>
              Tenant ID
              <input value={draftTenant} onChange={(event) => setDraftTenant(event.target.value)} placeholder="Organization tenant UUID" />
            </label>
            <button type="submit" disabled={!draftToken.trim() || !draftTenant.trim()}>
              Connect
            </button>
          </form>
          <p className="hint">You can copy the token and tenant from the Lilka desktop remote session settings.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Lilka Cloud</p>
          <strong>Coding Agents</strong>
        </div>
        <div className="topbar-actions">
          <button type="button" onClick={() => void load()} disabled={status === 'loading'}>
            {status === 'loading' ? 'Refreshing…' : 'Refresh'}
          </button>
          <button type="button" className="ghost" onClick={disconnect}>
            Disconnect
          </button>
        </div>
      </header>

      <section className="hero card">
        <NativeblocksFrame frameRoute="/home" Loading={NativeblocksLoading} Error={({ message }) => <NativeblocksError message={message} />} />
      </section>

      <section className="stats">
        <article className="card stat">
          <span>Queued</span>
          <strong>{summary.queued}</strong>
        </article>
        <article className="card stat">
          <span>Running</span>
          <strong>{summary.running}</strong>
        </article>
        <article className="card stat">
          <span>Succeeded</span>
          <strong>{summary.succeeded}</strong>
        </article>
        <article className="card stat">
          <span>Failed</span>
          <strong>{summary.failed}</strong>
        </article>
      </section>

      {error ? <p className="error card">{error}</p> : null}

      <section className="card">
        <div className="card-heading">
          <h2>New coding run</h2>
        </div>
        <form className="run-form" onSubmit={createRun}>
          <label>
            Deployment
            <select value={deploymentId} onChange={(event) => setDeploymentId(event.target.value)} required>
              <option value="">Select a deployment</option>
              {deployments.map((deployment) => (
                <option key={deployment.id} value={deployment.id}>
                  {deployment.name} ({deployment.status})
                </option>
              ))}
            </select>
          </label>
          <label>
            Project ID
            <input value={projectId} onChange={(event) => setProjectId(event.target.value)} placeholder="Project UUID" required />
          </label>
          <label className="wide">
            Prompt
            <textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              rows={3}
              placeholder="Implement the requested change and publish a diff"
              required
            />
          </label>
          <div className="wide">
            <button type="submit" disabled={!deploymentId || !projectId.trim() || !prompt.trim()}>
              Queue run
            </button>
          </div>
        </form>
        {createError ? <p className="error">{createError}</p> : null}
      </section>

      <section className="grid">
        <article className="card">
          <div className="card-heading">
            <h2>Cloud runs</h2>
            <span className="muted">{runs.length}</span>
          </div>
          {runs.length === 0 ? (
            <p className="muted">No runs yet.</p>
          ) : (
            <ul className="list">
              {runs.map((run) => (
                <li key={run.id}>
                  <code>{run.id.slice(0, 8)}</code>
                  <span className={`badge ${run.status}`}>{run.status}</span>
                  <time>{new Date(run.createdAt).toLocaleString()}</time>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="card">
          <div className="card-heading">
            <h2>Cloud tasks</h2>
            <span className="muted">{tasks.length}</span>
          </div>
          {tasks.length === 0 ? (
            <p className="muted">No tasks yet.</p>
          ) : (
            <ul className="list">
              {tasks.map((task) => (
                <li key={task.id}>
                  <code>{task.id.slice(0, 8)}</code>
                  <span className={`badge ${task.status}`}>{task.status}</span>
                  <time>{new Date(task.createdAt).toLocaleString()}</time>
                </li>
              ))}
            </ul>
          )}
        </article>
      </section>
    </main>
  );
}
