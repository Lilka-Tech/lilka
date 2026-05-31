// @ts-nocheck
import { Lightbulb } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { trpc } from '@/client/lilka/service';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' };
const headerStyle: CSSProperties = { padding: '18px 22px 14px', borderBottom: '1px solid var(--lk-border)', display: 'flex', alignItems: 'center', gap: 10 };
const tabsStyle: CSSProperties = { display: 'flex', gap: 2, padding: '8px 22px', borderBottom: '1px solid var(--lk-border)', background: 'var(--lk-bg-2)' };
const listStyle: CSSProperties = { flex: 1, overflowY: 'auto', padding: 16 };
const rowStyle: CSSProperties = { padding: '10px 14px', borderRadius: 6, border: '1px solid var(--lk-border)', marginBottom: 6 };

type Tab = 'proposals' | 'signals' | 'policies' | 'revisions';

export function ImprovementsView() {
  const [tab, setTab] = useState<Tab>('proposals');

  return (
    <section style={rootStyle} aria-label="Improvements">
      <header style={headerStyle}>
        <Icon name="Zap" size="md" />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 16, fontWeight: 650 }}>Improvements</div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 1 }}>Melhorias contínuas sugeridas pela IA.</div>
        </div>
      </header>
      <div style={tabsStyle}>
        {[
          { id: 'proposals' as const, label: 'Propostas' },
          { id: 'signals' as const, label: 'Sinais' },
          { id: 'policies' as const, label: 'Políticas' },
          { id: 'revisions' as const, label: 'Revisões' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            style={{
              padding: '4px 14px',
              borderRadius: 4,
              border: 0,
              background: tab === t.id ? 'var(--lk-panel)' : 'transparent',
              color: tab === t.id ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
              fontSize: 11.5,
              fontWeight: tab === t.id ? 600 : 500,
              cursor: 'pointer',
              boxShadow: tab === t.id ? 'var(--lk-sh-1)' : 'none',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'proposals' && <ProposalsTab />}
      {tab === 'signals' && <SignalsTab />}
      {tab === 'policies' && <PoliciesTab />}
      {tab === 'revisions' && <RevisionsTab />}
    </section>
  );
}

function ProposalsTab() {
  const utils = trpc.useUtils();
  const proposalsQuery = trpc.improvementRouter.queryProposals.useQuery({});
  const applyMutation = trpc.improvementRouter.applyProposal.useMutation({ onSuccess: () => utils.improvementRouter.queryProposals.invalidate() });
  const rejectMutation = trpc.improvementRouter.rejectProposal.useMutation({ onSuccess: () => utils.improvementRouter.queryProposals.invalidate() });

  const proposals = (proposalsQuery.data ?? []) as Array<{
    id: string;
    title: string;
    rationale: string;
    status: string;
    targetType: string;
    createdAt: string;
  }>;

  return (
    <div style={listStyle}>
      {proposalsQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, textAlign: 'center', padding: 32 }}>Carregando…</div>}
      {!proposalsQuery.isLoading && proposals.length === 0 && (
        <EmptyState icon={Lightbulb} title="Nenhuma proposta" description="Propostas de melhoria aparecerão aqui quando a IA identificar oportunidades." />
      )}
      {proposals.map((p) => (
        <div key={p.id} style={rowStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <StatusDot status={p.status} />
            <span style={{ fontSize: 13, fontWeight: 600, flex: 1 }}>{p.title}</span>
            <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)', fontFamily: 'var(--lk-ff-mono)' }}>{p.targetType}</span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 4, maxHeight: 48, overflow: 'hidden' }}>{p.rationale}</div>
          {p.status === 'pending' && (
            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
              <Button size="sm" variant="primary" onClick={() => applyMutation.mutate({ id: p.id })} disabled={applyMutation.isPending}>
                Aplicar
              </Button>
              <Button size="sm" onClick={() => rejectMutation.mutate({ id: p.id })} disabled={rejectMutation.isPending}>
                Rejeitar
              </Button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function SignalsTab() {
  const signalsQuery = trpc.improvementRouter.querySignals.useQuery({});
  const signals = (signalsQuery.data ?? []) as Array<{ id: string; type: string; content: string; source?: string | null; createdAt: string }>;

  return (
    <div style={listStyle}>
      {signalsQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, textAlign: 'center', padding: 32 }}>Carregando…</div>}
      {signals.length === 0 && !signalsQuery.isLoading && (
        <EmptyState icon={Lightbulb} title="Nenhum sinal" description="Sinais de melhoria são coletados automaticamente durante conversas e execuções." />
      )}
      {signals.map((s) => (
        <div key={s.id} style={rowStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 11, fontFamily: 'var(--lk-ff-mono)', color: 'var(--lk-accent)', fontWeight: 600 }}>{s.type}</span>
            {s.source && <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)' }}>{s.source}</span>}
          </div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 4, maxHeight: 48, overflow: 'hidden', whiteSpace: 'pre-wrap' }}>{s.content}</div>
        </div>
      ))}
    </div>
  );
}

function PoliciesTab() {
  const policiesQuery = trpc.improvementRouter.queryPolicies.useQuery({});
  const policies = (policiesQuery.data ?? []) as Array<{ id: string; scopeType: string; mode: string; inactivityTimeoutMinutes: number | null }>;

  return (
    <div style={listStyle}>
      {policiesQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, textAlign: 'center', padding: 32 }}>Carregando…</div>}
      {policies.map((p) => (
        <div key={p.id} style={{ ...rowStyle, display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{p.scopeType}</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>
              Modo: <strong>{p.mode}</strong>
              {p.inactivityTimeoutMinutes != null && ` · Timeout: ${p.inactivityTimeoutMinutes}min`}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function RevisionsTab() {
  const revisionsQuery = trpc.improvementRouter.queryRevisions.useQuery({});
  const revisions = (revisionsQuery.data ?? []) as Array<{ id: string; targetType: string; appliedBy: string; createdAt: string; proposalId?: string | null }>;

  return (
    <div style={listStyle}>
      {revisionsQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, textAlign: 'center', padding: 32 }}>Carregando…</div>}
      {revisions.length === 0 && !revisionsQuery.isLoading && (
        <EmptyState icon={Lightbulb} title="Nenhuma revisão" description="Revisões são criadas quando propostas são aplicadas." />
      )}
      {revisions.map((r) => (
        <div key={r.id} style={{ ...rowStyle, display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12, fontFamily: 'var(--lk-ff-mono)' }}>{r.targetType}</div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-4)', marginTop: 2 }}>Aplicado por: {r.appliedBy}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function StatusDot({ status }: { status: string }) {
  const color = status === 'pending' ? 'var(--lk-run)' : status === 'applied' ? 'var(--lk-ok)' : 'var(--lk-err)';
  return <span style={{ width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0 }} />;
}
