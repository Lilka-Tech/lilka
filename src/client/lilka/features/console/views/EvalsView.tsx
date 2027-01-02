import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { CreateEvalProposalDialog } from '@/client/lilka/features/evals/components/CreateEvalProposalDialog';
import { EvalProposalReviewDialog } from '@/client/lilka/features/evals/components/EvalProposalReviewDialog';
import { EvalRunsTab } from '@/client/lilka/features/evals/components/EvalRunsTab';
import { EvalSignalsTab } from '@/client/lilka/features/evals/components/EvalSignalsTab';
import { EvalSuitesTab } from '@/client/lilka/features/evals/components/EvalSuitesTab';
import { evalContentStyle, evalPanelStyle, evalScrollStyle } from '@/client/lilka/features/evals/evalUiShared';
import { MemorySection } from '@/client/lilka/features/memories/components/MemorySection';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { AutoApplyEvalPolicy } from '@/server/shared/enums/evals/auto-apply-eval-policy.enum';
import { EvalProposalStatus } from '@/server/shared/enums/evals/eval-proposal-status.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import styles from './EvalsView.module.css';

const TARGET_LABELS: Record<EvalTargetType, string> = {
  [EvalTargetType.MEMORY_ENGINE]: uiText('memory.engine.title'),
  [EvalTargetType.AGENT_PROMPT]: uiText('console.agent.prompt.e26643'),
  [EvalTargetType.SKILL]: 'Skill',
  [EvalTargetType.AGENCY]: uiText('components.agency.0a20ba'),
  [EvalTargetType.HOOK]: 'Hook',
  [EvalTargetType.TOOL]: 'Tool',
  [EvalTargetType.MEMORY]: uiText('memories.project.memory.98a4a4'),
};

const STATUS_LABELS: Record<EvalProposalStatus, string> = {
  [EvalProposalStatus.PENDING]: uiText('components.pending.87d9a8'),
  [EvalProposalStatus.APPLIED]: uiText('components.applied.e89005'),
  [EvalProposalStatus.REJECTED]: uiText('components.rejected.23bf35'),
};

type EvalsTab = 'suites' | 'runs' | 'signals' | 'proposals';
type FilterStatus = 'all' | EvalProposalStatus;

export interface EvalsViewProps {
  initialProposalId?: string | null;
  embedded?: boolean;
  projectId?: string | null;
  isApprover?: boolean;
}

export function EvalsView({ initialProposalId = null, embedded = false, projectId = null, isApprover = true }: EvalsViewProps) {
  const settings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const principal = settings.data?.activeAccountId ?? settings.data?.id;
  return (
    <section style={evalPanelStyle} className={embedded ? styles.embeddedPanel : undefined} aria-label={uiText('evals.title')}>
      {!embedded ? <TopBar icon="Sparkles" title={uiText('evals.title')} subtitle={uiText('evals.subtitle')} /> : null}
      {principal ? (
        <EvalsWorkspace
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

function EvalsWorkspace({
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
  const [activeTab, setActiveTab] = useState<EvalsTab>(initialProposalId ? 'proposals' : 'suites');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterStatus>('all');
  const [reviewProposalId, setReviewProposalId] = useState<string | null>(initialProposalId);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);

  useEffect(() => {
    if (initialProposalId) {
      setActiveTab('proposals');
      setReviewProposalId(initialProposalId);
    }
  }, [initialProposalId]);

  const { data: prefs, isLoading: prefsLoading } = trpc.notificationRouter.getPreferences.useQuery();
  const updatePreferences = trpc.notificationRouter.updatePreferences.useMutation({
    onSuccess: () => utils.notificationRouter.getPreferences.invalidate(),
  });

  const {
    data: proposals = [],
    isLoading,
    isError,
  } = trpc.evalRouter.queryProposals.useQuery({
    expectedPrincipal,
    projectId: projectId ?? undefined,
    ...(filter === 'all' ? {} : { status: filter }),
    limit: 100,
  });

  const { data: allProposals = [] } = trpc.evalRouter.queryProposals.useQuery({ limit: 200, expectedPrincipal, projectId: projectId ?? undefined });
  const reviewProposal = useMemo(() => proposals.find((item) => item.id === reviewProposalId) ?? null, [proposals, reviewProposalId]);

  const counts = useMemo(
    () => ({
      pending: allProposals.filter((item) => item.status === EvalProposalStatus.PENDING).length,
      applied: allProposals.filter((item) => item.status === EvalProposalStatus.APPLIED).length,
      rejected: allProposals.filter((item) => item.status === EvalProposalStatus.REJECTED).length,
    }),
    [allProposals],
  );

  const validateSkill = trpc.evalRouter.validateSkillProposal.useMutation({
    onSuccess: (result) => {
      void utils.evalRouter.queryProposals.invalidate();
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

  const runComparison = trpc.evalRouter.runProposalComparison.useMutation({
    onSuccess: (result) => {
      void utils.evalRouter.queryProposals.invalidate();
      void utils.evalRouter.listRuns.invalidate();
      setActionError(null);
      setActionSuccess(uiText('evals.proposal.comparisonDone', { status: result.run.status }));
      setSelectedRunId(result.run.id);
    },
    onError: (error) => setActionError(error.message),
  });

  const applyProposal = trpc.evalRouter.applyProposal.useMutation({
    onSuccess: (result) => {
      void utils.evalRouter.queryProposals.invalidate();
      setReviewProposalId(result.proposal.id);
      setActionError(null);
      setActionSuccess(result.applyResult.summary);
    },
    onError: (error) => {
      setActionSuccess(null);
      setActionError(error.message);
    },
  });

  const rejectProposal = trpc.evalRouter.rejectProposal.useMutation({
    onSuccess: (result) => {
      void utils.evalRouter.queryProposals.invalidate();
      setReviewProposalId(result.id);
      setActionError(null);
      setActionSuccess(uiText('components.proposal.rejected.6983c3'));
    },
    onError: (error) => {
      setActionSuccess(null);
      setActionError(error.message);
    },
  });

  const compensate = trpc.evalRouter.deriveCompensatingProposal.useMutation({
    onSuccess: (proposal) => {
      void utils.evalRouter.queryProposals.invalidate();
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

  const closeReview = () => {
    if (applyProposal.isPending || rejectProposal.isPending || validateSkill.isPending || compensate.isPending || runComparison.isPending) return;
    setReviewProposalId(null);
    setActionError(null);
    setActionSuccess(null);
  };

  const tabs: Array<{ id: EvalsTab; label: string }> = [
    { id: 'suites', label: uiText('evals.tab.suites') },
    { id: 'runs', label: uiText('evals.tab.runs') },
    { id: 'signals', label: uiText('evals.tab.signals') },
    { id: 'proposals', label: uiText('evals.tab.proposals') },
  ];

  return (
    <>
      <div style={evalScrollStyle}>
        <div style={evalContentStyle}>
          <div className={styles.tabBar} role="tablist" aria-label={uiText('evals.title')}>
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={styles.tabButton}
                style={{
                  background: activeTab === tab.id ? 'var(--lk-accent-soft)' : 'transparent',
                  color: activeTab === tab.id ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === 'suites' ? (
            <EvalSuitesTab
              projectId={projectId}
              onRunCreated={(runId) => {
                setSelectedRunId(runId);
                setActiveTab('runs');
              }}
            />
          ) : null}

          {activeTab === 'runs' ? <EvalRunsTab projectId={projectId} selectedRunId={selectedRunId} onSelectRun={setSelectedRunId} /> : null}

          {activeTab === 'signals' ? <EvalSignalsTab projectId={projectId} /> : null}

          {activeTab === 'proposals' ? (
            <>
              <MemorySection defaultExpanded title={uiText('console.automation.12abc5')} subtitle={uiText('evals.automation.subtitle')}>
                {prefsLoading ? <InlineStatus compact>{uiText('console.loading.preferences.1c0f4e')}</InlineStatus> : null}
                {updatePreferences.isError ? <InlineStatus tone="error">{updatePreferences.error.message}</InlineStatus> : null}
                {prefs ? (
                  <div className={styles.preferenceList}>
                    <PreferenceRow
                      label={uiText('components.notify.about.proposals.in.inbox.dbf343')}
                      help={uiText('console.get.notified.when.a.durable.proposal.is.created.b1838f')}
                      checked={prefs.evalProposal}
                      disabled={updatePreferences.isPending}
                      onChange={(checked) => updatePreferences.mutate({ evalProposal: checked })}
                    />
                    <Inline className="memory-feature" align="center" justify="between" gap={20}>
                      <div className={styles.preferenceText}>
                        <Text as="div" size={13} weight={600} tone="default">
                          {uiText('evals.policy.label')}
                        </Text>
                        <Text as="div" size={12} tone="muted" leading={1.45} className={styles.preferenceHelp}>
                          {isApprover ? uiText('evals.policy.help') : uiText('evals.policy.approverOnly')}
                        </Text>
                      </div>
                      <select
                        className="lk-select lk-control-compact"
                        aria-label={uiText('evals.policy.label')}
                        value={prefs.autoApplyEvalPolicy}
                        disabled={updatePreferences.isPending || !isApprover}
                        onChange={(e) => updatePreferences.mutate({ autoApplyEvalPolicy: e.target.value as AutoApplyEvalPolicy })}
                      >
                        <option value={AutoApplyEvalPolicy.OFF}>{uiText('evals.policy.off')}</option>
                        <option value={AutoApplyEvalPolicy.ALWAYS}>{uiText('evals.policy.always')}</option>
                        <option value={AutoApplyEvalPolicy.ONLY_WHEN_EVAL_PASSES}>{uiText('evals.policy.onlyWhenEvalPasses')}</option>
                      </select>
                    </Inline>
                  </div>
                ) : null}
              </MemorySection>

              <MemorySection defaultExpanded title={uiText('components.proposals.5bcdbc')} subtitle={uiText('evals.proposals.subtitle')}>
                <div className={styles.filterRow}>
                  {(['all', EvalProposalStatus.PENDING, EvalProposalStatus.APPLIED, EvalProposalStatus.REJECTED] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={filter === value}
                      onClick={() => setFilter(value)}
                      className={styles.filterButton}
                      style={{
                        background: filter === value ? 'var(--lk-accent-soft)' : 'transparent',
                        color: filter === value ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
                      }}
                    >
                      {value === 'all' ? uiText('components.all.8a3c34') : STATUS_LABELS[value]}
                    </button>
                  ))}
                  <Button size="sm" variant="ghost" onClick={() => setShowCreateDialog(true)} className={styles.filterCreateButton}>
                    {uiText('console.new.proposal.6e63b6')}
                  </Button>
                </div>

                <div className={styles.statGrid}>
                  <StatChip label={uiText('components.pending.020db6')} value={counts.pending} />
                  <StatChip label={uiText('components.applied.3d7916')} value={counts.applied} />
                  <StatChip label={uiText('components.rejected.297664')} value={counts.rejected} />
                </div>

                {isLoading ? <InlineStatus compact>{uiText('console.loading.proposals.3ea299')}</InlineStatus> : null}
                {isError ? <InlineStatus tone="error">{uiText('console.could.not.load.proposals.4b0389')}</InlineStatus> : null}

                {!isLoading && proposals.length === 0 ? (
                  <EmptyState
                    icon="Sparkles"
                    title={uiText('console.no.proposals.cfa64a')}
                    description={uiText('evals.proposals.emptyDescription')}
                    density="inline"
                  />
                ) : null}

                <div className={styles.proposalList}>
                  {proposals.map((proposal) => (
                    <button
                      key={proposal.id}
                      type="button"
                      onClick={() => {
                        setActionError(null);
                        setActionSuccess(null);
                        setReviewProposalId(proposal.id);
                      }}
                      className={styles.proposalRow}
                    >
                      <div className={styles.proposalRowHeader}>
                        <Chip>{STATUS_LABELS[proposal.status]}</Chip>
                        <Text as="span" size={10} tone="muted" className={styles.targetLabel}>
                          {TARGET_LABELS[proposal.targetType]}
                        </Text>
                      </div>
                      <Text as="div" size={13} className={styles.proposalTitle}>
                        {proposal.title}
                      </Text>
                      {proposal.targetName ? (
                        <Text as="div" size={11} tone="muted" className={styles.proposalTarget}>
                          {proposal.targetName}
                        </Text>
                      ) : null}
                      {proposal.rationale ? (
                        <Text as="div" size={12} tone="muted" leading={1.45} className={styles.proposalRationale}>
                          {proposal.rationale}
                        </Text>
                      ) : null}
                    </button>
                  ))}
                </div>
              </MemorySection>
            </>
          ) : null}
        </div>
      </div>

      <EvalProposalReviewDialog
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
        isRunningComparison={runComparison.isPending}
        onRunComparison={() => {
          if (!reviewProposal) return;
          setActionError(null);
          setActionSuccess(null);
          runComparison.mutate({ proposalId: reviewProposal.id });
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

      <CreateEvalProposalDialog
        isOpen={showCreateDialog}
        projectId={projectId}
        onClose={() => setShowCreateDialog(false)}
        onSuccess={() => {
          setShowCreateDialog(false);
          void utils.evalRouter.queryProposals.invalidate();
        }}
      />
    </>
  );
}

function StatChip({ label, value }: { label: string; value: number }) {
  return (
    <div className={styles.statCard}>
      <Text as="div" size={10} tone="muted" className={styles.statLabel}>
        {label}
      </Text>
      <Text as="div" size={18} weight={700} tone="default" className={styles.statValue}>
        {value}
      </Text>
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
    <Inline className="memory-feature" align="center" justify="between" gap={20}>
      <div className={styles.preferenceText}>
        <Text as="div" size={13} weight={600} tone="default">
          {label}
        </Text>
        <Text as="div" size={12} tone="muted" leading={1.45} className={styles.preferenceHelp}>
          {help}
        </Text>
      </div>
      <Toggle on={checked} disabled={disabled} onChange={onChange} ariaLabel={label} />
    </Inline>
  );
}
