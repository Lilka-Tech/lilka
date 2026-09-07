import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { resolveApiRestOrigin } from '@/client/lilka/config';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { apiTrpc, apiTrpcClient } from '@/client/lilka/service';

type RecordRow = { id: string; name?: string; status?: string; createdAt?: string; activeRevisionId?: string; revision?: number; targetKind?: string };
type AgencyDeploymentOption = { revisionId: string; name: string };
class CloudRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly correlationId?: string,
  ) {
    super(message);
  }
}
const ACTIVE_TENANT_KEY = 'lilka:active-tenant-id';

export function CloudPage() {
  const { getAccessToken } = useAuth();
  const tenants = apiTrpc.tenants.list.useQuery();
  const [tenantId, setTenantId] = useState(() => localStorage.getItem(ACTIVE_TENANT_KEY) ?? '');
  const [section, setSection] = useState<'billing' | 'deployments' | 'endpoints' | 'runs' | 'api-keys'>(() =>
    new URLSearchParams(window.location.search).get('section') === 'endpoints' ? 'endpoints' : 'billing',
  );
  const [rows, setRows] = useState<RecordRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [deploymentName, setDeploymentName] = useState('');
  const [artifactDigest, setArtifactDigest] = useState('');
  const [deploymentId, setDeploymentId] = useState('');
  const [endpointRevisionId, setEndpointRevisionId] = useState('');
  const [bindingsJson, setBindingsJson] = useState('{}');
  const [selected, setSelected] = useState<RecordRow | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [billing, setBilling] = useState<any>(null);
  const [agencyDeployments, setAgencyDeployments] = useState<AgencyDeploymentOption[]>([]);
  const apiOrigin = useMemo(() => resolveApiRestOrigin(), []);
  useEffect(() => {
    if (!tenantId && tenants.data?.[0]) setTenantId(tenants.data[0].id);
  }, [tenantId, tenants.data]);
  useEffect(() => {
    if (tenantId) localStorage.setItem(ACTIVE_TENANT_KEY, tenantId);
  }, [tenantId]);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === ACTIVE_TENANT_KEY && event.newValue) setTenantId(event.newValue);
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  const request = useCallback(
    async (path: string, init?: RequestInit) => {
      const token = await getAccessToken();
      if (!token) throw new Error('Faça login para administrar a Lilka Cloud');
      const response = await fetch(`${apiOrigin}${path}`, {
        ...init,
        headers: { authorization: `Bearer ${token}`, 'x-lilka-tenant-id': tenantId, 'content-type': 'application/json', ...init?.headers },
      });
      const body = await response.json();
      if (!response.ok) {
        const payload = body?.error ?? body;
        throw new CloudRequestError(
          response.status,
          payload?.code ?? 'request_failed',
          payload?.message ?? body?.message ?? 'Falha na API Cloud',
          payload?.correlationId,
        );
      }
      return body;
    },
    [apiOrigin, getAccessToken, tenantId],
  );
  const reload = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    setError(null);
    setSelected(null);
    setDetail(null);
    try {
      const billingSummary = await request('/v1/billing/summary');
      setBilling(billingSummary);
      if (section === 'billing') {
        setRows([]);
        return;
      }
      if (section === 'endpoints') {
        const deployments = await request('/v1/cloud/deployments');
        const activeDeployments = (Array.isArray(deployments) ? deployments : []).filter(
          (deployment: RecordRow) => deployment.status === 'active' && deployment.activeRevisionId,
        );
        const options = await Promise.all(
          activeDeployments.map(async (deployment: RecordRow) => {
            const revisions = await request(`/v1/cloud/deployments/${deployment.id}/revisions`);
            const activeRevision = (Array.isArray(revisions) ? revisions : []).find(
              (revision: RecordRow) => revision.id === deployment.activeRevisionId && revision.targetKind === 'agency',
            );
            return activeRevision ? { revisionId: activeRevision.id, name: deployment.name ?? deployment.id } : null;
          }),
        );
        setAgencyDeployments(options.filter((option): option is AgencyDeploymentOption => option !== null));
      }
      const path =
        section === 'deployments'
          ? '/v1/cloud/deployments'
          : section === 'endpoints'
            ? '/v1/webhooks'
            : section === 'runs'
              ? '/v1/runs'
              : '/v1/marketplace/api-keys';
      const data = await request(path);
      setRows(Array.isArray(data) ? data : (data.items ?? []));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, [request, section, tenantId]);
  const canUseWebhooks = Boolean(billing?.entitlement?.capabilities?.includes('webhooks'));
  useEffect(() => {
    void reload();
  }, [reload]);
  const createApiKey = async () => {
    try {
      const created = await request('/v1/marketplace/api-keys', {
        method: 'POST',
        body: JSON.stringify({ name: 'Cloud console', scopes: ['runs:create', 'runs:read', 'runs:cancel'] }),
      });
      window.prompt('Copie agora. Esta chave não será exibida novamente:', created.token);
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const deploy = async () => {
    setError(null);
    try {
      const bindings = JSON.parse(bindingsJson);
      let id = deploymentId;
      if (!id) {
        const deployment = await request('/v1/cloud/deployments', { method: 'POST', body: JSON.stringify({ name: deploymentName }) });
        id = deployment.id;
        setDeploymentId(id);
      }
      const revision = await request(`/v1/cloud/deployments/${id}/revisions`, {
        method: 'POST',
        body: JSON.stringify({ artifactDigest, policy: { egress: 'deny-by-default' }, bindings }),
      });
      await request(`/v1/cloud/deployments/${id}/activate`, { method: 'POST', body: JSON.stringify({ revisionId: revision.id }) });
      setDeploymentName('');
      setArtifactDigest('');
      setBindingsJson('{}');
      setDeploymentId('');
      await reload();
    } catch (cause) {
      setError(
        cause instanceof CloudRequestError
          ? `${cause.code}: ${cause.message}${cause.correlationId ? ` · ${cause.correlationId}` : ''}`
          : cause instanceof Error
            ? cause.message
            : String(cause),
      );
    }
  };
  const createEndpoint = async () => {
    setError(null);
    try {
      const endpoint = await request('/v1/webhooks', {
        method: 'POST',
        body: JSON.stringify({ deploymentRevisionId: endpointRevisionId, provider: 'generic', mapping: {} }),
      });
      const webhookUrl = `${apiOrigin}/v1/hooks/${endpoint.endpoint.publicId}`;
      window.prompt('Copie agora a URL e o segredo. O segredo não será exibido novamente:', `URL: ${webhookUrl}\nSecret: ${endpoint.secret}`);
      setEndpointRevisionId('');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const runAction = async (id: string, action: 'cancel' | 'retry') => {
    try {
      await request(`/v1/runs/${id}/${action}`, { method: 'POST', headers: action === 'retry' ? { 'idempotency-key': crypto.randomUUID() } : undefined });
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const inspect = async (row: RecordRow) => {
    setSelected(row);
    setError(null);
    try {
      const path =
        section === 'deployments'
          ? `/v1/cloud/deployments/${row.id}/revisions`
          : section === 'endpoints'
            ? `/v1/webhooks/${row.id}/deliveries`
            : section === 'runs'
              ? `/v1/cloud/runs/${row.id}/details`
              : '';
      setDetail(path ? await request(path) : row);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const testDeployment = async (id: string) => {
    const run = await request(`/v1/cloud/deployments/${id}/test`, {
      method: 'POST',
      headers: { 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify({ input: { source: 'cloud-console' } }),
    });
    setSection('runs');
    setRows([run]);
    setSelected(run);
    setDetail(await request(`/v1/cloud/runs/${run.id}/details`));
  };
  const rollback = async (deployment: RecordRow) => {
    const revisions = await request(`/v1/cloud/deployments/${deployment.id}/revisions`);
    const target = (Array.isArray(revisions) ? revisions : []).find((revision: RecordRow) => revision.id !== deployment.activeRevisionId);
    if (!target) {
      setError('Não existe revisão anterior disponível.');
      return;
    }
    await request(`/v1/cloud/deployments/${deployment.id}/rollback`, { method: 'POST', body: JSON.stringify({ revisionId: target.id }) });
    await reload();
  };
  const previewEndpoint = async (id: string) => {
    const raw = window.prompt('Payload Datadog para preview:', '{"title":"Synthetic alert","body":"test"}');
    if (!raw) return;
    try {
      setDetail(await request(`/v1/webhooks/${id}/test`, { method: 'POST', body: raw }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const endpointAction = async (id: string, action: 'rotate-secret' | 'disable') => {
    const result = await request(`/v1/webhooks/${id}/${action}`, {
      method: 'POST',
      body: action === 'rotate-secret' ? JSON.stringify({ overlapSeconds: 300 }) : '{}',
    });
    if (action === 'rotate-secret') window.prompt('Copie o novo segredo agora:', result.secret);
    await reload();
  };
  const billingAction = async (action: 'checkout' | 'portal') => {
    try {
      const returnUrl = `${window.location.origin}/cloud`;
      const result =
        action === 'checkout'
          ? await apiTrpcClient.billing.checkout.mutate({ successUrl: returnUrl, cancelUrl: returnUrl })
          : await apiTrpcClient.billing.portal.mutate({ returnUrl });
      window.location.assign(result.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  useEffect(() => {
    if (section !== 'runs' || !selected || ['succeeded', 'failed', 'cancelled', 'timed_out'].includes(selected.status ?? '')) return;
    const timer = window.setInterval(() => {
      void request(`/v1/cloud/runs/${selected.id}/details`).then((value) => {
        setDetail(value);
        setSelected(value.run);
      });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [request, section, selected]);

  return (
    <main style={{ flex: 1, overflow: 'auto', padding: 28, background: 'var(--lk-bg)', color: 'var(--lk-fg)' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'center' }}>
        <div>
          <h1 style={{ fontSize: 20, margin: 0 }}>Lilka Cloud</h1>
          <p style={{ color: 'var(--lk-fg-3)' }}>Deployments, webhooks, execuções e credenciais do cliente ativo.</p>
        </div>
        <select aria-label="Cliente ativo" value={tenantId} onChange={(event) => setTenantId(event.target.value)}>
          {tenants.data?.map((tenant) => (
            <option key={tenant.id} value={tenant.id}>
              {tenant.name} · {tenant.role}
            </option>
          ))}
        </select>
      </header>
      <nav style={{ display: 'flex', gap: 8, margin: '20px 0' }}>
        {(['billing', 'deployments', 'endpoints', 'runs', 'api-keys'] as const).map((item) => (
          <Button key={item} variant={section === item ? 'primary' : 'default'} onClick={() => setSection(item)}>
            {item}
          </Button>
        ))}
      </nav>
      {section === 'billing' && billing ? (
        <section aria-label="Plano e uso" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
          <article style={{ border: '1px solid var(--lk-border)', padding: 14, borderRadius: 8 }}>
            <strong>Plano {billing.entitlement?.plan ?? 'Free'}</strong>
            <p>{(billing.entitlement?.capabilities ?? []).join(', ') || 'Sem execução cloud'}</p>
            <div style={{ display: 'flex', gap: 6 }}>
              <Button size="sm" onClick={() => void billingAction('checkout')}>
                Assinar Pro
              </Button>
              <Button size="sm" onClick={() => void billingAction('portal')}>
                Gerenciar cobrança
              </Button>
            </div>
          </article>
          <article style={{ border: '1px solid var(--lk-border)', padding: 14, borderRadius: 8 }}>
            <strong>Compute</strong>
            <p>
              {billing.quota?.usage?.compute_ms ?? 0} / {billing.quota?.limits?.monthlyComputeMs ?? 0} ms
            </p>
          </article>
          <article style={{ border: '1px solid var(--lk-border)', padding: 14, borderRadius: 8 }}>
            <strong>Custo</strong>
            <p>
              {billing.quota?.usage?.cost_cents ?? 0} / {billing.quota?.limits?.monthlyBudgetCents ?? 0} centavos
            </p>
            <small>Renova em {billing.quota?.resetAt ? new Date(billing.quota.resetAt).toLocaleDateString() : '—'}</small>
          </article>
        </section>
      ) : null}
      {section === 'deployments' ? (
        <section aria-label="Publicar deployment" style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 1fr auto', gap: 8 }}>
          <input
            aria-label="Nome do deployment"
            value={deploymentName}
            onChange={(event) => setDeploymentName(event.target.value)}
            placeholder="Monitor Datadog"
          />
          <input
            aria-label="Digest SHA-256 aprovado"
            value={artifactDigest}
            onChange={(event) => setArtifactDigest(event.target.value)}
            placeholder="Digest SHA-256 aprovado"
          />
          <input
            aria-label="Bindings de secrets"
            value={bindingsJson}
            onChange={(event) => setBindingsJson(event.target.value)}
            placeholder='{"OPENAI_KEY":"secret-id"}'
          />
          <Button disabled={!deploymentName.trim() || !/^[a-f0-9]{64}$/i.test(artifactDigest)} onClick={() => void deploy()}>
            Preflight e ativar
          </Button>
        </section>
      ) : null}
      {section === 'endpoints' ? (
        <section aria-label="Criar trigger webhook" style={{ display: 'grid', gap: 10 }}>
          <div style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 14 }}>
            <strong>Webhook · Pro</strong>
            <p style={{ color: 'var(--lk-fg-3)', marginBottom: canUseWebhooks ? 0 : 10 }}>
              Receba um POST autenticado e use o payload como entrada de uma agência publicada na Lilka Cloud.
            </p>
            {!canUseWebhooks ? (
              <Button size="sm" onClick={() => void billingAction('checkout')}>
                Assinar Pro para criar e usar webhooks
              </Button>
            ) : null}
          </div>
          <select
            aria-label="Agência publicada"
            value={endpointRevisionId}
            onChange={(event) => setEndpointRevisionId(event.target.value)}
            disabled={!canUseWebhooks}
          >
            <option value="">Selecione uma agência publicada</option>
            {agencyDeployments.map((deployment) => (
              <option key={deployment.revisionId} value={deployment.revisionId}>
                {deployment.name}
              </option>
            ))}
          </select>
          {canUseWebhooks && agencyDeployments.length === 0 ? (
            <small style={{ color: 'var(--lk-fg-3)' }}>Publique e ative uma agência antes de criar o webhook.</small>
          ) : null}
          <Button disabled={!canUseWebhooks || !endpointRevisionId} onClick={() => void createEndpoint()}>
            Criar webhook para a agência
          </Button>
        </section>
      ) : null}
      {section === 'api-keys' ? <Button onClick={() => void createApiKey()}>Criar API key</Button> : null}
      {error ? (
        <p role="alert" style={{ color: 'var(--lk-danger, #e45)' }}>
          {error}
        </p>
      ) : null}
      {section !== 'billing' &&
        (loading ? (
          <p>Carregando…</p>
        ) : (
          <div style={{ display: 'grid', gap: 8, marginTop: 16 }}>
            {rows.length === 0 ? (
              <p style={{ color: 'var(--lk-fg-3)' }}>Nenhum registro neste cliente.</p>
            ) : (
              rows.map((row) => (
                <article
                  key={row.id}
                  onClick={() => void inspect(row)}
                  style={{
                    border: `1px solid ${selected?.id === row.id ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                    borderRadius: 8,
                    padding: 12,
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 8,
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <strong>{row.name ?? row.id}</strong>
                    <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>
                      {row.status ?? 'ativo'}
                      {row.createdAt ? ` · ${new Date(row.createdAt).toLocaleString()}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {section === 'runs' ? (
                      <>
                        <Button
                          size="sm"
                          onClick={(event) => {
                            event.stopPropagation();
                            void runAction(row.id, 'cancel');
                          }}
                        >
                          Cancelar
                        </Button>
                        <Button
                          size="sm"
                          onClick={(event) => {
                            event.stopPropagation();
                            void runAction(row.id, 'retry');
                          }}
                        >
                          Repetir
                        </Button>
                      </>
                    ) : null}
                    {section === 'deployments' ? (
                      <>
                        <Button
                          size="sm"
                          onClick={(event) => {
                            event.stopPropagation();
                            void testDeployment(row.id);
                          }}
                        >
                          Testar
                        </Button>
                        <Button
                          size="sm"
                          onClick={(event) => {
                            event.stopPropagation();
                            void rollback(row);
                          }}
                        >
                          Rollback
                        </Button>
                      </>
                    ) : null}
                    {section === 'endpoints' ? (
                      <>
                        <Button
                          size="sm"
                          onClick={(event) => {
                            event.stopPropagation();
                            void previewEndpoint(row.id);
                          }}
                        >
                          Preview
                        </Button>
                        <Button
                          size="sm"
                          onClick={(event) => {
                            event.stopPropagation();
                            void endpointAction(row.id, 'rotate-secret');
                          }}
                        >
                          Rotacionar
                        </Button>
                        <Button
                          size="sm"
                          onClick={(event) => {
                            event.stopPropagation();
                            void endpointAction(row.id, 'disable');
                          }}
                        >
                          Desabilitar
                        </Button>
                      </>
                    ) : null}
                  </div>
                </article>
              ))
            )}
          </div>
        ))}
      {detail ? (
        <section aria-label="Detalhes" style={{ marginTop: 16, border: '1px solid var(--lk-border)', borderRadius: 8, padding: 14 }}>
          <h2 style={{ fontSize: 14 }}>Timeline, histórico e artifacts</h2>
          {detail.estimatedCostCents !== undefined ? <p>Custo estimado: {detail.estimatedCostCents} centavos</p> : null}
          <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 320, overflow: 'auto', fontSize: 11 }}>{JSON.stringify(detail, null, 2)}</pre>
        </section>
      ) : null}
    </main>
  );
}
