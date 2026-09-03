import { Sparkles } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { CreateProposalDialog } from '@/client/lilka/features/improvements/components/CreateProposalDialog';
import { ImprovementProposalReviewDialog } from '@/client/lilka/features/improvements/components/ImprovementProposalReviewDialog';
import { ImprovementTriggerInfoCard } from '@/client/lilka/features/improvements/components/ImprovementTriggerInfoCard';
import {
  improvementCardStyle,
  improvementContentStyle,
  improvementPanelStyle,
  improvementScrollStyle,
} from '@/client/lilka/features/improvements/improvementUiShared';
import { trpc } from '@/client/lilka/service';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';

const embeddedPanelStyle: CSSProperties = {
  ...improvementPanelStyle,
  width: '100%',
};

const listStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

const proposalRowStyle: CSSProperties = {
  width: '100%',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: '10px 12px',
  background: 'var(--lk-bg-2)',
  textAlign: 'left',
  cursor: 'pointer',
  color: 'var(--lk-fg)',
  fontFamily: 'var(--lk-ff)',
};

const statGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
  gap: 10,
  marginBottom: 12,
};

const filterRowStyle: CSSProperties = {
  display: 'flex',
  gap: 8,
  flexWrap: 'wrap',
  alignItems: 'center',
  marginBottom: 12,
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
  embedded?: boolean;
  projectId?: string | null;
  /** Whether the current user can approve improvements (owner or admin). Defaults to true for local-only use. */
  isApprover?: boolean;
}

export function ImprovementsView({ initialProposalId = null, embedded = false, projectId = null, isApprover = true }: ImprovementsViewProps) {
  return (
    <section style={embedded ? embeddedPanelStyle : improvementPanelStyle} aria-label="Melhorias">
      {!embedded ? <TopBar icon="Sparkles" title="Melhorias" subtitle="Propostas do Improvement Manager, revisão e automação do projeto." /> : null}
      <ImprovementsWorkspace initialProposalId={initialProposalId} projectId={projectId} isApprover={isApprover} />
    </section>
  );
}

function ImprovementsWorkspace({
  initialProposalId,
  projectId,
  isApprover,
}: {
  initialProposalId: string | null;
  projectId: string | null;
  isApprover: boolean;
}) {
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<FilterStatus>('all');
  const [reviewProposalId, setReviewProposalId] = useState<string | null>(initialProposalId);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);

  useEffect(() => {
    if (initialProposalId) setReviewProposalId(initialProposalId);
  }, [initialProposalId]);

  const { data: prefs, isLoading: prefsLoading } = trpc.notificationRouter.getPreferences.useQuery();
  const behaviors = trpc.systemBehaviorRouter.querySystemBehaviors.useQuery(projectId ? { projectId } : undefined);
  const selfImprovementBehavior = behaviors.data?.find((behavior) => behavior.key === 'self-improvement');
  const updatePreferences = trpc.notificationRouter.updatePreferences.useMutation({
    onSuccess: () => utils.notificationRouter.getPreferences.invalidate(),
  });

  const {
    data: proposals = [],
    isLoading,
    isError,
  } = trpc.improvementRouter.queryProposals.useQuery({
    ...(filter === 'all' ? {} : { status: filter }),
    limit: 100,
  });

  // Separate unfiltered query for total counts (avoids counts changing when filtering)
  const { data: allProposals = [] } = trpc.improvementRouter.queryProposals.useQuery({ limit: 200 });

  const reviewProposal = useMemo(() => proposals.find((item) => item.id === reviewProposalId) ?? null, [proposals, reviewProposalId]);

  const counts = useMemo(
    () => ({
      pending: allProposals.filter((item) => item.status === ImprovementProposalStatus.PENDING).length,
      applied: allProposals.filter((item) => item.status === ImprovementProposalStatus.APPLIED).length,
      rejected: allProposals.filter((item) => item.status === ImprovementProposalStatus.REJECTED).length,
    }),
    [allProposals],
  );

  const applyProposal = trpc.improvementRouter.applyProposal.useMutation({
    onSuccess: (result) => {
      utils.improvementRouter.queryProposals.invalidate();
      setReviewProposalId(result.proposal.id);
      setActionError(null);
      setActionSuccess(result.applyResult.summary);
    },
    onError: (error) => {
      setActionSuccess(null);
      setActionError(error.message);
    },
  });

  const rejectProposal = trpc.improvementRouter.rejectProposal.useMutation({
    onSuccess: (result) => {
      utils.improvementRouter.queryProposals.invalidate();
      setReviewProposalId(result.id);
      setActionError(null);
      setActionSuccess('Proposta rejeitada.');
    },
    onError: (error) => {
      setActionSuccess(null);
      setActionError(error.message);
    },
  });

  const openReview = (proposalId: string) => {
    setActionError(null);
    setActionSuccess(null);
    setReviewProposalId(proposalId);
  };

  const closeReview = () => {
    if (applyProposal.isPending || rejectProposal.isPending) return;
    setReviewProposalId(null);
    setActionError(null);
    setActionSuccess(null);
  };

  return (
    <>
      <div style={improvementScrollStyle}>
        <div style={improvementContentStyle}>
          <CollapsibleCard defaultExpanded title="Automação" subtitle="Quando rodar, notificações e aprovação automática">
            {prefsLoading ? <InlineStatus compact>Carregando preferências…</InlineStatus> : null}
            {updatePreferences.isError ? <InlineStatus tone="error">{updatePreferences.error.message}</InlineStatus> : null}
            <InlineStatus compact tone={selfImprovementBehavior?.enabled ? 'success' : 'warning'}>
              Comportamento Self Improvement: {selfImprovementBehavior?.enabled ? 'disponível' : 'desabilitado'} ·{' '}
              {selfImprovementBehavior?.activeTriggerCount ?? 0} schedule(s) ativo(s)
            </InlineStatus>

            <ImprovementTriggerInfoCard />

            {prefs ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 14 }}>
                <PreferenceRow
                  label="Notificar propostas na inbox"
                  help="Receba um aviso quando uma proposta durável for criada."
                  checked={prefs.improvementProposal}
                  disabled={updatePreferences.isPending}
                  onChange={(checked) => updatePreferences.mutate({ improvementProposal: checked })}
                />
                <PreferenceRow
                  label="Aplicar melhorias automaticamente"
                  help={
                    isApprover
                      ? 'Pode alterar AGENTS.md, skills, prompts, agências e arquivos do workspace sem revisão individual.'
                      : 'Somente aprovadores do projeto (owner ou admin) podem ativar a aprovação automática.'
                  }
                  checked={prefs.autoApplyImprovementProposals}
                  disabled={updatePreferences.isPending || !isApprover}
                  onChange={(checked) => {
                    if (
                      checked &&
                      !window.confirm(
                        `Ativar aplicação automática${projectId ? ` neste projeto (${projectId})` : ''}? Propostas poderão alterar prompts, skills, agências e arquivos sem revisão individual.`,
                      )
                    )
                      return;
                    updatePreferences.mutate({ autoApplyImprovementProposals: checked });
                  }}
                />
              </div>
            ) : null}
          </CollapsibleCard>

          <CollapsibleCard defaultExpanded title="Propostas" subtitle="Revise e decida mudanças sugeridas pelo Improvement Manager">
            <div style={filterRowStyle}>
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
              <Button size="sm" variant="ghost" onClick={() => setShowCreateDialog(true)} style={{ marginLeft: 'auto' }}>
                + Nova proposta
              </Button>
            </div>

            <div style={statGridStyle}>
              <StatChip label="Pendentes" value={counts.pending} />
              <StatChip label="Aplicadas" value={counts.applied} />
              <StatChip label="Rejeitadas" value={counts.rejected} />
            </div>

            {isLoading ? <InlineStatus compact>Carregando propostas…</InlineStatus> : null}
            {isError ? <InlineStatus tone="error">Não foi possível carregar propostas.</InlineStatus> : null}

            {!isLoading && proposals.length === 0 ? (
              <EmptyState
                icon={Sparkles}
                title="Sem propostas"
                description="Quando o Improvement Manager registrar uma proposta para revisão, ela aparecerá aqui."
                density="inline"
              />
            ) : null}

            <div style={listStyle}>
              {proposals.map((proposal) => (
                <button key={proposal.id} type="button" onClick={() => openReview(proposal.id)} style={proposalRowStyle}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <Chip>{STATUS_LABELS[proposal.status]}</Chip>
                    <span style={{ fontSize: 10, color: 'var(--lk-fg-3)', marginLeft: 'auto' }}>{TARGET_LABELS[proposal.targetType]}</span>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 650, marginBottom: 4 }}>{proposal.title}</div>
                  {proposal.targetName ? <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginBottom: 4 }}>{proposal.targetName}</div> : null}
                  {proposal.rationale ? (
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--lk-fg-3)',
                        lineHeight: 1.45,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {proposal.rationale}
                    </div>
                  ) : null}
                </button>
              ))}
            </div>
          </CollapsibleCard>
        </div>
      </div>

      <ImprovementProposalReviewDialog
        proposal={reviewProposal}
        isOpen={reviewProposalId !== null}
        isApplying={applyProposal.isPending}
        isRejecting={rejectProposal.isPending}
        actionError={actionError}
        actionSuccess={actionSuccess}
        onClose={closeReview}
        onApply={() => {
          if (!reviewProposal) return;
          setActionError(null);
          setActionSuccess(null);
          applyProposal.mutate({ id: reviewProposal.id });
        }}
        onReject={() => {
          if (!reviewProposal) return;
          setActionError(null);
          setActionSuccess(null);
          rejectProposal.mutate({ id: reviewProposal.id });
        }}
      />

      <CreateProposalDialog
        isOpen={showCreateDialog}
        projectId={projectId}
        onClose={() => setShowCreateDialog(false)}
        onSuccess={() => {
          setShowCreateDialog(false);
          utils.improvementRouter.queryProposals.invalidate();
        }}
      />
    </>
  );
}

function StatChip({ label, value }: { label: string; value: number }) {
  return (
    <div style={{ ...improvementCardStyle, padding: '8px 10px', textAlign: 'center' }}>
      <div style={{ fontSize: 10, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.3 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--lk-fg)', marginTop: 2 }}>{value}</div>
    </div>
  );
}

function PreferenceRow({
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  help: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, paddingTop: 4 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>{label}</div>
        <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 4, lineHeight: 1.45 }}>{help}</div>
      </div>
      <Toggle on={checked} disabled={disabled} onChange={onChange} ariaLabel={label} />
    </div>
  );
}
