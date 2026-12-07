import { Sparkles } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { CreateProposalDialog } from '@/client/lilka/features/improvements/components/CreateProposalDialog';
import { ImprovementProposalReviewDialog } from '@/client/lilka/features/improvements/components/ImprovementProposalReviewDialog';
import {
  improvementCardStyle,
  improvementContentStyle,
  improvementPanelStyle,
  improvementScrollStyle,
} from '@/client/lilka/features/improvements/improvementUiShared';
import { MemorySection } from '@/client/lilka/features/memories/components/MemorySection';
import { t as uiText } from '@/client/lilka/i18n';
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
  border: '1px solid color-mix(in srgb, var(--lk-border) 72%, transparent)',
  borderRadius: 16,
  padding: '18px 20px',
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
  [ImprovementTargetType.MEMORY_ENGINE]: uiText('memory.engine.title'),
  [ImprovementTargetType.AGENT_PROMPT]: uiText('console.agent.prompt.e26643'),
  [ImprovementTargetType.SKILL]: 'Skill',
  [ImprovementTargetType.AGENCY]: uiText('components.agency.0a20ba'),
  [ImprovementTargetType.MEMORY]: uiText('memories.project.memory.98a4a4'),
};

const STATUS_LABELS: Record<ImprovementProposalStatus, string> = {
  [ImprovementProposalStatus.PENDING]: uiText('components.pending.87d9a8'),
  [ImprovementProposalStatus.APPLIED]: uiText('components.applied.e89005'),
  [ImprovementProposalStatus.REJECTED]: uiText('components.rejected.23bf35'),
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
  const settings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const principal = settings.data?.activeAccountId ?? settings.data?.id;
  return (
    <section style={embedded ? embeddedPanelStyle : improvementPanelStyle} aria-label={uiText('components.improvements.944ffb')}>
      {!embedded ? (
        <TopBar
          icon="Sparkles"
          title={uiText('components.improvements.944ffb')}
          subtitle={uiText('console.improvement.manager.proposals.review.and.project.automation.f891db')}
        />
      ) : null}
      {principal ? (
        <ImprovementsWorkspace
          key={`${projectId}:${principal}`}
          expectedPrincipal={principal}
          initialProposalId={initialProposalId}
          projectId={projectId}
          isApprover={isApprover}
        />
      ) : null}
    </section>
  );
}

function ImprovementsWorkspace({
  initialProposalId,
  expectedPrincipal,
  projectId,
  isApprover,
}: {
  initialProposalId: string | null;
  expectedPrincipal: string;
  projectId: string | null;
  isApprover: boolean;
}) {
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<FilterStatus>('all');
  const [reviewProposalId, setReviewProposalId] = useState<string | null>(initialProposalId);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [pendingAutoApply, setPendingAutoApply] = useState(false);

  useEffect(() => {
    if (initialProposalId) setReviewProposalId(initialProposalId);
  }, [initialProposalId]);

  const { data: prefs, isLoading: prefsLoading } = trpc.notificationRouter.getPreferences.useQuery();
  const updatePreferences = trpc.notificationRouter.updatePreferences.useMutation({
    onSuccess: () => utils.notificationRouter.getPreferences.invalidate(),
  });

  const {
    data: proposals = [],
    isLoading,
    isError,
  } = trpc.improvementRouter.queryProposals.useQuery({
    expectedPrincipal,
    projectId: projectId ?? undefined,
    ...(filter === 'all' ? {} : { status: filter }),
    limit: 100,
  });

  // Separate unfiltered query for total counts (avoids counts changing when filtering)
  const { data: allProposals = [] } = trpc.improvementRouter.queryProposals.useQuery({ limit: 200, expectedPrincipal, projectId: projectId ?? undefined });

  const reviewProposal = useMemo(() => proposals.find((item) => item.id === reviewProposalId) ?? null, [proposals, reviewProposalId]);

  const counts = useMemo(
    () => ({
      pending: allProposals.filter((item) => item.status === ImprovementProposalStatus.PENDING).length,
      applied: allProposals.filter((item) => item.status === ImprovementProposalStatus.APPLIED).length,
      rejected: allProposals.filter((item) => item.status === ImprovementProposalStatus.REJECTED).length,
    }),
    [allProposals],
  );

  const validateSkill = trpc.improvementRouter.validateSkillProposal.useMutation({
    onSuccess: (result) => {
      // Validation may apply the package automatically under the existing approval policy.
      void utils.improvementRouter.queryProposals.invalidate();
      void utils.skillRouter.querySkills.invalidate();
      setActionSuccess(result.passed ? uiText('memory.learning.validationPassed') : null);
      setActionError(
        result.passed
          ? null
          : result.scripts
              .filter((item) => !item.passed)
              .map((item) => `${item.name}: ${item.reason ?? 'failed'}`)
              .join('; '),
      );
    },
    onError: (error) => setActionError(error.message),
  });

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
      setActionSuccess(uiText('components.proposal.rejected.6983c3'));
    },
    onError: (error) => {
      setActionSuccess(null);
      setActionError(error.message);
    },
  });

  const compensate = trpc.improvementRouter.deriveCompensatingProposal.useMutation({
    onSuccess: (proposal) => {
      void utils.improvementRouter.queryProposals.invalidate();
      setFilter('all');
      setReviewProposalId(proposal.id);
      setActionError(null);
      setActionSuccess(uiText('memory.learning.restoreProposed'));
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
    if (applyProposal.isPending || rejectProposal.isPending || validateSkill.isPending || compensate.isPending) return;
    setReviewProposalId(null);
    setActionError(null);
    setActionSuccess(null);
  };

  return (
    <>
      <div style={improvementScrollStyle}>
        <div style={improvementContentStyle}>
          <MemorySection
            defaultExpanded
            title={uiText('console.automation.12abc5')}
            subtitle={uiText('console.scheduling.notifications.and.automatic.approval.84fef1')}
          >
            {prefsLoading ? <InlineStatus compact>{uiText('console.loading.preferences.1c0f4e')}</InlineStatus> : null}
            {updatePreferences.isError ? <InlineStatus tone="error">{updatePreferences.error.message}</InlineStatus> : null}
            {prefs ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 14 }}>
                <PreferenceRow
                  label={uiText('components.notify.about.proposals.in.inbox.dbf343')}
                  help={uiText('console.get.notified.when.a.durable.proposal.is.created.b1838f')}
                  checked={prefs.improvementProposal}
                  disabled={updatePreferences.isPending}
                  onChange={(checked) => updatePreferences.mutate({ improvementProposal: checked })}
                />
                <PreferenceRow
                  label={uiText('components.apply.improvements.automatically.942747')}
                  help={
                    isApprover
                      ? uiText('console.may.change.agents.md.skills.prompts.agencies.and.workspace.cd674c')
                      : uiText('console.only.project.approvers.owner.or.admin.can.enable.automatic.3841c9')
                  }
                  checked={prefs.autoApplyImprovementProposals}
                  disabled={updatePreferences.isPending || !isApprover}
                  onChange={(checked) => {
                    if (checked) {
                      setPendingAutoApply(true);
                      return;
                    }
                    updatePreferences.mutate({ autoApplyImprovementProposals: false });
                  }}
                />
              </div>
            ) : null}
          </MemorySection>

          <MemorySection
            defaultExpanded
            title={uiText('components.proposals.5bcdbc')}
            subtitle={uiText('console.review.and.decide.on.changes.suggested.by.improvement.manager.6d84e7')}
          >
            <div style={filterRowStyle}>
              {(['all', ImprovementProposalStatus.PENDING, ImprovementProposalStatus.APPLIED, ImprovementProposalStatus.REJECTED] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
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
                  {value === 'all' ? uiText('components.all.8a3c34') : STATUS_LABELS[value]}
                </button>
              ))}
              <Button size="sm" variant="ghost" onClick={() => setShowCreateDialog(true)} style={{ marginLeft: 'auto' }}>
                {uiText('console.new.proposal.6e63b6')}
              </Button>
            </div>

            <div style={statGridStyle}>
              <StatChip label={uiText('components.pending.020db6')} value={counts.pending} />
              <StatChip label={uiText('components.applied.3d7916')} value={counts.applied} />
              <StatChip label={uiText('components.rejected.297664')} value={counts.rejected} />
            </div>

            {isLoading ? <InlineStatus compact>{uiText('console.loading.proposals.3ea299')}</InlineStatus> : null}
            {isError ? <InlineStatus tone="error">{uiText('console.could.not.load.proposals.4b0389')}</InlineStatus> : null}

            {!isLoading && proposals.length === 0 ? (
              <EmptyState
                icon={Sparkles}
                title={uiText('console.no.proposals.cfa64a')}
                description={uiText('console.when.improvement.manager.submits.a.proposal.for.review.it.12955f')}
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
          </MemorySection>
        </div>
      </div>

      <ImprovementProposalReviewDialog
        proposal={reviewProposal}
        isOpen={reviewProposalId !== null}
        isApprover={isApprover}
        isCompensating={compensate.isPending}
        onCompensate={() => {
          if (!isApprover || !reviewProposal) return;
          setActionError(null);
          setActionSuccess(null);
          compensate.mutate({ id: reviewProposal.id, expectedPrincipal });
        }}
        isApplying={applyProposal.isPending}
        isValidating={validateSkill.isPending}
        onValidate={() => {
          if (isApprover && reviewProposal) {
            setActionError(null);
            setActionSuccess(null);
            validateSkill.mutate({ id: reviewProposal.id, expectedPrincipal });
          }
        }}
        isRejecting={rejectProposal.isPending}
        actionError={actionError}
        actionSuccess={actionSuccess}
        onClose={closeReview}
        onApply={() => {
          if (!isApprover || !reviewProposal) return;
          setActionError(null);
          setActionSuccess(null);
          applyProposal.mutate({ id: reviewProposal.id, expectedPrincipal });
        }}
        onReject={() => {
          if (!isApprover || !reviewProposal) return;
          setActionError(null);
          setActionSuccess(null);
          rejectProposal.mutate({ id: reviewProposal.id, expectedPrincipal });
        }}
      />

      <ConfirmDialog
        isOpen={pendingAutoApply}
        title={uiText('components.apply.improvements.automatically.942747')}
        message={uiText('console.enable.automatic.application.proposals.may.change.prompts.skills.71d0a5', {
          value0: projectId ? uiText('console.in.this.project.e9d310', { value0: projectId }) : '',
        })}
        variant="primary"
        isPending={updatePreferences.isPending}
        errorMessage={updatePreferences.error?.message ?? null}
        onCancel={() => {
          if (!updatePreferences.isPending) setPendingAutoApply(false);
        }}
        onConfirm={() => {
          updatePreferences.mutate(
            { autoApplyImprovementProposals: true },
            {
              onSuccess: () => setPendingAutoApply(false),
            },
          );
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
    <div className="memory-feature" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 20 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>{label}</div>
        <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 4, lineHeight: 1.45 }}>{help}</div>
      </div>
      <Toggle on={checked} disabled={disabled} onChange={onChange} ariaLabel={label} />
    </div>
  );
}
