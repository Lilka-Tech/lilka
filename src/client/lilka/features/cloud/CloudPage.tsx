import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { apiTrpc } from '@/client/lilka/service';
import { config } from '@/client/lilka/config';

type RecordRow = { id: string; name?: string; status?: string; createdAt?: string };
const ACTIVE_TENANT_KEY = 'lilka:active-tenant-id';

export function CloudPage() {
  const { getAccessToken } = useAuth();
  const tenants = apiTrpc.tenants.list.useQuery();
  const [tenantId, setTenantId] = useState(() => localStorage.getItem(ACTIVE_TENANT_KEY) ?? '');
  const [section, setSection] = useState<'deployments' | 'endpoints' | 'runs' | 'api-keys'>('deployments');
  const [rows, setRows] = useState<RecordRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const apiOrigin = useMemo(() => new URL(config.apiUrl, window.location.href).origin, []);
  useEffect(() => { if (!tenantId && tenants.data?.[0]) setTenantId(tenants.data[0].id); }, [tenantId, tenants.data]);
  useEffect(() => { if (tenantId) localStorage.setItem(ACTIVE_TENANT_KEY, tenantId); }, [tenantId]);

  const request = async (path: string, init?: RequestInit) => { const token = await getAccessToken(); if (!token) throw new Error('Faça login para administrar a Lilka Cloud'); const response = await fetch(`${apiOrigin}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'x-lilka-tenant-id': tenantId, 'content-type': 'application/json', ...init?.headers } }); const body = await response.json(); if (!response.ok) throw new Error(body?.message ?? 'Falha na API Cloud'); return body; };
  const reload = async () => { if (!tenantId) return; setLoading(true); setError(null); try { const path = section === 'deployments' ? '/v1/cloud/deployments' : section === 'endpoints' ? '/v1/webhooks' : section === 'runs' ? '/v1/runs' : '/v1/marketplace/api-keys'; const data = await request(path); setRows(Array.isArray(data) ? data : data.items ?? []); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); } finally { setLoading(false); } };
  useEffect(() => { void reload(); }, [tenantId, section]);
  const createApiKey = async () => { try { const created = await request('/v1/marketplace/api-keys', { method: 'POST', body: JSON.stringify({ name: 'Cloud console', scopes: ['runs:create', 'runs:read', 'runs:cancel'] }) }); window.prompt('Copie agora. Esta chave não será exibida novamente:', created.token); await reload(); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); } };

  return <main style={{ flex: 1, overflow: 'auto', padding: 28, background: 'var(--lk-bg)', color: 'var(--lk-fg)' }}>
    <header style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'center' }}><div><h1 style={{ fontSize: 20, margin: 0 }}>Lilka Cloud</h1><p style={{ color: 'var(--lk-fg-3)' }}>Deployments, webhooks, execuções e credenciais do cliente ativo.</p></div><select aria-label="Cliente ativo" value={tenantId} onChange={event => setTenantId(event.target.value)}>{tenants.data?.map(tenant => <option key={tenant.id} value={tenant.id}>{tenant.name} · {tenant.role}</option>)}</select></header>
    <nav style={{ display: 'flex', gap: 8, margin: '20px 0' }}>{(['deployments','endpoints','runs','api-keys'] as const).map(item => <Button key={item} variant={section === item ? 'primary' : 'default'} onClick={() => setSection(item)}>{item}</Button>)}</nav>
    {section === 'api-keys' ? <Button onClick={() => void createApiKey()}>Criar API key</Button> : null}
    {error ? <p role="alert" style={{ color: 'var(--lk-danger, #e45)' }}>{error}</p> : null}
    {loading ? <p>Carregando…</p> : <div style={{ display: 'grid', gap: 8, marginTop: 16 }}>{rows.length === 0 ? <p style={{ color: 'var(--lk-fg-3)' }}>Nenhum registro neste cliente.</p> : rows.map(row => <article key={row.id} style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 12 }}><strong>{row.name ?? row.id}</strong><div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>{row.status ?? 'ativo'}{row.createdAt ? ` · ${new Date(row.createdAt).toLocaleString()}` : ''}</div></article>)}</div>}
  </main>;
}
