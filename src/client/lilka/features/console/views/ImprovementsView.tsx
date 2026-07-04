import { Sparkles } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' };
const splitStyle: CSSProperties = { flex: 1, display: 'grid', gridTemplateColumns: '320px minmax(0, 1fr)', minHeight: 0, minWidth: 0 };
const railStyle: CSSProperties = { borderRight: '1px solid var(--lk-border)', background: 'var(--lk-bg-2)', display: 'flex', flexDirection: 'column', minHeight: 0 };
const railListStyle: CSSProperties = { flex: 1, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 8 };
const itemStyle: CSSProperties = {
  width: '100%',
  border: '1px solid transparent',
  borderRadius: 8,
  padding: '10px 12px',
  background: 'transparent',
  textAlign: 'left',
  cursor: 'pointer',
  color: 'var(--lk-fg)',
};
const detailStyle: CSSProperties = { flex: 1, minHeight: 0, overflowY: 'auto', padding: 20 };
const sectionStyle: CSSProperties = { marginBottom: 18 };
const labelStyle: CSSProperties = { fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 6 };
const bodyStyle: CSSProperties = { fontSize: 13, lineHeight: 1.55, color: 'var(--lk-fg)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' };
const codeStyle: CSSProperties = {
  margin: 0,
  padding: 12,
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  fontSize: 12,
  lineHeight: 1.45,
  overflowX: 'auto',
  fontFamily: 'var(--lk-ff-mono)',
};

const TARGET_LABELS: Record<ImprovementTargetType, string> = {
  [ImprovementTargetType.AGENT_PROMPT]: 'Prompt de agente',
  [ImprovementTargetType.SKILL]: 'Skill',
  [ImprovementTargetType.AGENCY]: 'Agência',
};

const STATUS_LABELS: Record<ImprovementProposalStatus, string> = {
  [ImprovementProposalStatus.PENDING]: 'Pendente',
  [ImprovementProposalStatus.APPLIED]: 'Aplicada',
  [ImprovementProposalStatus.REJECTED]: 'Rejeitada',
};

type FilterStatus = 'all' | ImprovementProposalStatus;

export interface ImprovementsViewProps {
  initialProposalId?: string | null;
}

export function ImprovementsView({ initialProposalId = null }: ImprovementsViewProps) {
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<FilterStatus>('all');
  const [selectedId, setSelectedId] = useState<string | null>(initialProposalId);

  useEffect(() => {
    if (initialProposalId) setSelectedId(initialProposalId);
  }, [initialProposalId]);

  const { data: proposals = [], isLoading, isError } = trpc.improvementRouter.queryProposals.useQuery({
    ...(filter === 'all' ? {} : { status: filter }),
    limit: 100,
  });

  const selected = useMemo(() => proposals.find((item) => item.id === selectedId) ?? null, [proposals, selectedId]);

  const applyProposal = trpc.improvementRouter.applyProposal.useMutation({
    onSuccess: (result) => {
      utils.improvementRouter.queryProposals.invalidate();
      setSelectedId(result.proposal.id);
    },
  });

  const rejectProposal = trpc.improvementRouter.rejectProposal.useMutation({
    onSuccess: (result) => {
      utils.improvementRouter.queryProposals.invalidate();
      setSelectedId(result.id);
    },
  });

  return (
    <section style={rootStyle} aria-label="Melhorias">
      <TopBar
        icon="Sparkles"
        title="Melhorias"
        subtitle="Propostas evidence-based do Improvement Manager aguardando revisão ou já executadas."
      />
      <div style={{ padding: '0 16px 12px', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {(['all', ImprovementProposalStatus.PENDING, ImprovementProposalStatus.APPLIED, ImprovementProposalStatus.REJECTED] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setFilter(value)}
            style={{
              border: '1px solid var(--lk-border)',
              borderRadius: 999,
              padding: '4px 10px',
              fontSize: 12,
              cursor: 'pointer',
              background: filter === value ? 'var(--lk-accent-soft)' : 'transparent',
              color: filter === value ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
            }}
          >
            {value === 'all' ? 'Todas' : STATUS_LABELS[value]}
          </button>
        ))}
      </div>
      <div style={splitStyle}>
        <aside style={railStyle}>
          <div style={railListStyle}>
            {isLoading ? <InlineStatus>Carregando propostas…</InlineStatus> : null}
            {isError ? <InlineStatus tone="error">Não foi possível carregar propostas.</InlineStatus> : null}
            {!isLoading && proposals.length === 0 ? (
              <EmptyState icon={Sparkles} title="Sem propostas" description="Quando o Improvement Manager enviar propostas duráveis, elas aparecerão aqui." density="inline" />
            ) : null}
            {proposals.map((proposal) => {
              const isActive = proposal.id === selectedId;
              return (
                <button
                  key={proposal.id}
                  type="button"
                  onClick={() => setSelectedId(proposal.id)}
                  style={{
                    ...itemStyle,
                    ...(isActive ? { background: 'var(--lk-panel)', borderColor: 'var(--lk-border)' } : {}),
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <Chip>{STATUS_LABELS[proposal.status]}</Chip>
                    <span style={{ fontSize: 10, color: 'var(--lk-fg-3)', marginLeft: 'auto' }}>{TARGET_LABELS[proposal.targetType]}</span>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 650, marginBottom: 4 }}>{proposal.title}</div>
                  {proposal.targetName ? <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{proposal.targetName}</div> : null}
                </button>
              );
            })}
          </div>
        </aside>
        <div style={detailStyle}>
          {!selected ? (
            <EmptyState icon={Sparkles} title="Selecione uma proposta" description="Escolha uma proposta na lista para revisar evidências e aplicar a mudança." density="fill" />
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 20 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                    <Chip>{STATUS_LABELS[selected.status]}</Chip>
                    <Chip>{TARGET_LABELS[selected.targetType]}</Chip>
                  </div>
                  <h2 style={{ margin: 0, fontSize: 18, color: 'var(--lk-fg)' }}>{selected.title}</h2>
                  {selected.targetName ? <p style={{ margin: '6px 0 0', color: 'var(--lk-fg-2)', fontSize: 13 }}>{selected.targetName}</p> : null}
                </div>
                {selected.status === ImprovementProposalStatus.PENDING ? (
                  <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                    <Button variant="ghost" size="sm" onClick={() => rejectProposal.mutate({ id: selected.id })} disabled={rejectProposal.isPending}>
                      Rejeitar
                    </Button>
                    <Button variant="primary" size="sm" onClick={() => applyProposal.mutate({ id: selected.id })} disabled={applyProposal.isPending}>
                      Aplicar
                    </Button>
                  </div>
                ) : null}
              </div>

              {applyProposal.isError ? <InlineStatus tone="error">Falha ao aplicar: {applyProposal.error.message}</InlineStatus> : null}
              {applyProposal.isSuccess ? <InlineStatus tone="success">{applyProposal.data.applyResult.summary}</InlineStatus> : null}

              <div style={sectionStyle}>
                <div style={labelStyle}>Racional</div>
                <div style={bodyStyle}>{selected.rationale ?? '—'}</div>
              </div>
              {selected.validationPlan ? (
                <div style={sectionStyle}>
                  <div style={labelStyle}>Plano de validação</div>
                  <div style={bodyStyle}>{selected.validationPlan}</div>
                </div>
              ) : null}
              {selected.riskAssessment ? (
                <div style={sectionStyle}>
                  <div style={labelStyle}>Riscos</div>
                  <div style={bodyStyle}>{selected.riskAssessment}</div>
                </div>
              ) : null}
              <div style={sectionStyle}>
                <div style={labelStyle}>Mudança proposta</div>
                <pre style={codeStyle}>{JSON.stringify(selected.proposedChange ?? {}, null, 2)}</pre>
              </div>
              {selected.metadata ? (
                <div style={sectionStyle}>
                  <div style={labelStyle}>Metadados</div>
                  <pre style={codeStyle}>{JSON.stringify(selected.metadata, null, 2)}</pre>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
