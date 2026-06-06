// @ts-nocheck
import { Lightbulb } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' };
const listStyle: CSSProperties = { flex: 1, overflowY: 'auto', padding: 16 };
const rowStyle: CSSProperties = { padding: '10px 14px', borderRadius: 6, border: '1px solid var(--lk-border)', marginBottom: 6 };

type Tab = 'proposals' | 'signals' | 'policies' | 'revisions';

const tabs: TopBarTabDef[] = [
  { id: 'proposals', label: 'Propostas' },
  { id: 'signals', label: 'Sinais' },
  { id: 'policies', label: 'Políticas' },
  { id: 'revisions', label: 'Revisões' },
];

export function ImprovementsView() {
  const [tab, setTab] = useState<Tab>('proposals');

  return (
    <section style={rootStyle} aria-label="Improvements">
      <TopBar
        icon="Zap"
        title="Improvements"
        subtitle="Melhorias contínuas sugeridas pela IA."
        tabs={tabs}
        activeTab={tab}
        onTabChange={(id) => setTab(id as Tab)}
      />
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
      {proposalsQuery.isLoading && <InlineStatus>Carregando propostas pendentes, aplicadas e rejeitadas.</InlineStatus>}
      {proposalsQuery.isError && (
        <InlineStatus tone="error">Não foi possível carregar propostas. Tente atualizar a Console antes de aplicar ou rejeitar melhorias.</InlineStatus>
      )}
      {(applyMutation.isError || rejectMutation.isError) && (
        <InlineStatus tone="error" style={{ marginBottom: 8 }}>
          {applyMutation.error?.message ?? rejectMutation.error?.message ?? 'A ação na proposta falhou.'}
        </InlineStatus>
      )}
      {!proposalsQuery.isLoading && !proposalsQuery.isError && proposals.length === 0 && (
        <EmptyState
          icon={Lightbulb}
          title="Propostas aparecerão após avaliação"
          description="Quando a IA identificar uma melhoria concreta, ela entra aqui para revisão antes de ser aplicada."
        />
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
                {applyMutation.isPending ? 'Aplicando...' : 'Aplicar proposta'}
              </Button>
              <Button size="sm" onClick={() => rejectMutation.mutate({ id: p.id })} disabled={rejectMutation.isPending}>
                {rejectMutation.isPending ? 'Rejeitando...' : 'Rejeitar proposta'}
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
      {signalsQuery.isLoading && <InlineStatus>Carregando sinais coletados em conversas e execuções.</InlineStatus>}
      {signalsQuery.isError && <InlineStatus tone="error">Não foi possível carregar sinais. As propostas existentes não foram alteradas.</InlineStatus>}
      {signals.length === 0 && !signalsQuery.isLoading && !signalsQuery.isError && (
        <EmptyState
          icon={Lightbulb}
          title="Sinais serão coletados automaticamente"
          description="Conversas e execuções podem gerar sinais. Eles ficam aqui como matéria-prima para futuras propostas."
        />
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
      {policiesQuery.isLoading && <InlineStatus>Carregando políticas de melhoria e limites de inatividade.</InlineStatus>}
      {policiesQuery.isError && (
        <InlineStatus tone="error">Não foi possível carregar políticas. Revise o serviço local antes de ajustar a automação.</InlineStatus>
      )}
      {!policiesQuery.isLoading && !policiesQuery.isError && policies.length === 0 && (
        <EmptyState
          icon={Lightbulb}
          title="Políticas ainda não disponíveis"
          description="Quando a política de melhoria for configurada, este painel mostrará modo, escopo e timeout."
        />
      )}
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
      {revisionsQuery.isLoading && <InlineStatus>Carregando revisões aplicadas a partir de propostas.</InlineStatus>}
      {revisionsQuery.isError && (
        <InlineStatus tone="error">Não foi possível carregar revisões. O histórico de propostas aplicadas pode estar incompleto.</InlineStatus>
      )}
      {revisions.length === 0 && !revisionsQuery.isLoading && !revisionsQuery.isError && (
        <EmptyState
          icon={Lightbulb}
          title="Revisões surgem após aplicar propostas"
          description="Aplique uma proposta para registrar quem aplicou, o alvo revisado e o vínculo com a proposta original."
        />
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
