import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { MemorySection } from '@/client/lilka/features/memories/components/MemorySection';
import { t as uiText } from '@/client/lilka/i18n';
import { EvalProposalStatus } from '@/server/shared/enums/evals/eval-proposal-status.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { evalCodeStyle } from '../evalUiShared';

type EvalProposalSummary = {
  id: string;
  source?: string | null;
  targetType: EvalTargetType;
  targetName: string | null;
  title: string;
  rationale: string | null;
  proposedChange: Record<string, unknown> | null;
  validationPlan: string | null;
  riskAssessment: string | null;
  status: EvalProposalStatus;
  suiteSlug?: string | null;
  latestEvalRunId?: string | null;
  metadata: Record<string, unknown> | null;
};

const TARGET_LABELS: Record<EvalTargetType, string> = {
  [EvalTargetType.MEMORY_ENGINE]: uiText('memory.engine.title'),
  [EvalTargetType.AGENT_PROMPT]: uiText('console.agent.prompt.e26643'),
  [EvalTargetType.SKILL]: 'Skill',
  [EvalTargetType.AGENCY]: uiText('components.agency.0a20ba'),
  [EvalTargetType.HOOK]: 'Hook',
  [EvalTargetType.TOOL]: 'Tool',
  [EvalTargetType.MEMORY]: uiText('processing.memory'),
};

const STATUS_LABELS: Record<EvalProposalStatus, string> = {
  [EvalProposalStatus.PENDING]: uiText('components.pending.87d9a8'),
  [EvalProposalStatus.APPLIED]: uiText('components.applied.e89005'),
  [EvalProposalStatus.REJECTED]: uiText('components.rejected.23bf35'),
};

const contentStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 20 };
const chipsStyle: CSSProperties = { display: 'flex', gap: 6, flexWrap: 'wrap' };
const textStyle: CSSProperties = { margin: 0, fontSize: 13, lineHeight: 1.55, color: 'var(--lk-fg)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' };

interface EvalProposalReviewDialogProps {
  proposal: EvalProposalSummary | null;
  isOpen: boolean;
  isApprover?: boolean;
  isValidating?: boolean;
  onValidate?: () => void;
  isRunningComparison?: boolean;
  onRunComparison?: () => void;
  isCompensating?: boolean;
  onCompensate?: () => void;
  isApplying?: boolean;
  isRejecting?: boolean;
  actionError?: string | null;
  actionSuccess?: string | null;
  onClose: () => void;
  onApply: () => void;
  onReject: () => void;
}

export function EvalProposalReviewDialog({
  proposal,
  isOpen,
  isApprover = true,
  isValidating = false,
  onValidate,
  isRunningComparison = false,
  onRunComparison,
  isCompensating = false,
  onCompensate,
  isApplying = false,
  isRejecting = false,
  actionError = null,
  actionSuccess = null,
  onClose,
  onApply,
  onReject,
}: EvalProposalReviewDialogProps) {
  const isPending = isApplying || isRejecting || isValidating || isCompensating || isRunningComparison;
  const canReview = isApprover && proposal?.status === EvalProposalStatus.PENDING;
  const requiresReconciliation = Boolean(proposal?.metadata?.reconciliationRequired);
  const missingEvalEvidence = !proposal?.suiteSlug && !proposal?.latestEvalRunId;

  if (!proposal) return null;

  const handleClose = () => {
    if (isPending) return;
    onClose();
  };

  return (
    <Dialog
      open={isOpen}
      onClose={handleClose}
      pending={isPending}
      title={proposal.title}
      description={proposal.targetName ?? undefined}
      size="custom"
      width={760}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={handleClose} disabled={isPending}>
            {canReview ? uiText('components.close.7b2006') : uiText('components.finish.13e7b0')}
          </Button>
          {isApprover &&
          proposal.status === EvalProposalStatus.APPLIED &&
          proposal.source === 'eval-engine' &&
          proposal.targetType !== EvalTargetType.MEMORY_ENGINE &&
          onCompensate ? (
            <Button variant="ghost" size="sm" onClick={onCompensate} disabled={isPending}>
              {uiText('memory.learning.proposeRestore')}
            </Button>
          ) : null}
          {canReview ? (
            <>
              {onRunComparison && proposal.targetType !== EvalTargetType.MEMORY_ENGINE ? (
                <Button variant="ghost" size="sm" onClick={onRunComparison} disabled={isPending}>
                  {isRunningComparison ? uiText('evals.proposal.validatingSandbox') : uiText('evals.proposal.validateAbSandbox')}
                </Button>
              ) : null}
              {proposal.targetType === EvalTargetType.SKILL && proposal.proposedChange?.learningPackage === true && onValidate ? (
                <Button variant="ghost" size="sm" onClick={onValidate} disabled={isPending}>
                  {uiText('memory.learning.validateSkill')}
                </Button>
              ) : null}
              <Button variant="ghost" size="sm" onClick={onReject} disabled={isPending}>
                {isRejecting ? uiText('components.rejecting.1e80c1') : uiText('components.reject.eedfd1')}
              </Button>
              <Button variant="primary" size="sm" onClick={onApply} disabled={isPending || requiresReconciliation}>
                {isApplying ? uiText('components.applying.b82f84') : uiText('components.apply.4ac3b3')}
              </Button>
            </>
          ) : null}
        </>
      }
    >
      <div style={contentStyle}>
        <div style={chipsStyle}>
          <Chip>{STATUS_LABELS[proposal.status]}</Chip>
          <Chip>{TARGET_LABELS[proposal.targetType]}</Chip>
          {proposal.suiteSlug ? <Chip>{proposal.suiteSlug}</Chip> : null}
        </div>

        {missingEvalEvidence && canReview ? <InlineStatus tone="info">{uiText('evals.proposal.optionalEvalNotice')}</InlineStatus> : null}
        {requiresReconciliation ? <InlineStatus tone="warning">{uiText('processing.reconciliationRequired')}</InlineStatus> : null}
        {actionError ? <InlineStatus tone="error">{actionError}</InlineStatus> : null}
        {actionSuccess ? <InlineStatus tone="success">{actionSuccess}</InlineStatus> : null}

        {proposal.source === 'compensation' && proposal.proposedChange?.reviewedDiff && typeof proposal.proposedChange.reviewedDiff === 'object' ? (
          <MemorySection defaultExpanded title={uiText('memory.learning.restorationDiff')}>
            <p>{uiText('memory.learning.before')}</p>
            <pre style={evalCodeStyle}>{JSON.stringify((proposal.proposedChange.reviewedDiff as Record<string, unknown>).before, null, 2)}</pre>
            <p>{uiText('memory.learning.after')}</p>
            <pre style={evalCodeStyle}>{JSON.stringify((proposal.proposedChange.reviewedDiff as Record<string, unknown>).after, null, 2)}</pre>
          </MemorySection>
        ) : null}

        <MemorySection defaultExpanded title={uiText('components.rationale.45c169')} subtitle={uiText('components.proposal.reason.739801')}>
          <p style={textStyle}>{proposal.rationale?.trim() || uiText('evals.proposal.noRationale')}</p>
        </MemorySection>

        {proposal.riskAssessment ? (
          <MemorySection defaultExpanded={false} title={uiText('components.risks.0c0ab1')} subtitle={uiText('components.expected.impact.54db6d')}>
            <p style={textStyle}>{proposal.riskAssessment}</p>
          </MemorySection>
        ) : null}

        {proposal.targetType === EvalTargetType.MEMORY_ENGINE ? (
          <MemorySection defaultExpanded title={uiText('memory.engine.evaluation')}>
            <pre style={evalCodeStyle}>
              {JSON.stringify(
                {
                  baseRevisionId: proposal.proposedChange?.baseRevisionId,
                  candidateRevisionId: proposal.proposedChange?.candidateRevisionId,
                  evaluationId: proposal.proposedChange?.evaluationId,
                  evaluation: proposal.metadata?.evaluation,
                  owner: proposal.metadata?.engineOwner,
                },
                null,
                2,
              )}
            </pre>
          </MemorySection>
        ) : null}
        {proposal.validationPlan ? (
          <MemorySection defaultExpanded={false} title={uiText('chat.validation.a5089c')} subtitle={uiText('evals.proposal.howToVerify')}>
            <p style={textStyle}>{proposal.validationPlan}</p>
          </MemorySection>
        ) : null}

        {typeof proposal.proposedChange?.body === 'string' ||
        typeof proposal.proposedChange?.systemPromptDelta === 'string' ||
        typeof proposal.proposedChange?.source === 'string' ? (
          <MemorySection defaultExpanded title={uiText('evals.proposal.proposedChange')}>
            {typeof proposal.proposedChange.path === 'string' ? (
              <p style={textStyle}>
                {uiText('processing.target')}: {proposal.proposedChange.path}
              </p>
            ) : null}
            <pre style={evalCodeStyle}>
              {String(proposal.proposedChange.source ?? proposal.proposedChange.body ?? proposal.proposedChange.systemPromptDelta)}
            </pre>
            {typeof proposal.proposedChange.expectedVersion === 'string' ? (
              <p style={textStyle}>
                {uiText('processing.expectedVersion')}: {proposal.proposedChange.expectedVersion}
              </p>
            ) : null}
          </MemorySection>
        ) : null}

        {proposal.targetType === EvalTargetType.SKILL && proposal.proposedChange?.learningPackage === true ? (
          <MemorySection defaultExpanded title={uiText('memory.learning.skillFiles')}>
            {(Array.isArray(proposal.proposedChange.filePatches)
              ? proposal.proposedChange.filePatches
              : Array.isArray(proposal.proposedChange.files)
                ? proposal.proposedChange.files
                : []
            ).map((file, index) => {
              if (!file || typeof file !== 'object' || typeof file.path !== 'string') return null;
              return (
                <section key={`${file.path}:${index}`}>
                  <strong>{file.path}</strong>
                  {typeof file.before === 'string' ? (
                    <>
                      <p>{uiText('memory.learning.before')}</p>
                      <pre style={evalCodeStyle}>{file.before}</pre>
                    </>
                  ) : null}
                  <p>{uiText('memory.learning.after')}</p>
                  <pre style={evalCodeStyle}>
                    {typeof file.after === 'string' ? file.after : typeof file.content === 'string' ? file.content : uiText('memory.learning.fileRemoved')}
                  </pre>
                </section>
              );
            })}
          </MemorySection>
        ) : null}

        {Array.isArray(proposal.metadata?.dependentProposalIds) && proposal.metadata.dependentProposalIds.length > 0 ? (
          <InlineStatus tone="info">
            {uiText('memory.learning.dependencies')}: {proposal.metadata.dependentProposalIds.filter((id) => typeof id === 'string').join(', ')}
          </InlineStatus>
        ) : null}
        {proposal.metadata?.evidence ? (
          <MemorySection defaultExpanded title={uiText('processing.evidence')}>
            <pre style={evalCodeStyle}>
              {typeof proposal.metadata.evidence === 'string' ? proposal.metadata.evidence : JSON.stringify(proposal.metadata.evidence, null, 2)}
            </pre>
          </MemorySection>
        ) : null}

        <MemorySection defaultExpanded={false} title={uiText('evals.proposal.proposedChange')} subtitle={uiText('evals.proposal.payload')}>
          <pre style={evalCodeStyle}>{JSON.stringify(proposal.proposedChange ?? {}, null, 2)}</pre>
        </MemorySection>
      </div>
    </Dialog>
  );
}
