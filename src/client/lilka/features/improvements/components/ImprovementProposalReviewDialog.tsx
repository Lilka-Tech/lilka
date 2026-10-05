import type { CSSProperties } from 'react';
import { useEffect, useId, useRef } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';

export type ImprovementProposalSummary = {
  id: string;
  targetType: ImprovementTargetType;
  targetName: string | null;
  title: string;
  rationale: string | null;
  proposedChange: Record<string, unknown> | null;
  validationPlan: string | null;
  riskAssessment: string | null;
  status: ImprovementProposalStatus;
  metadata: Record<string, unknown> | null;
};

const TARGET_LABELS: Record<ImprovementTargetType, string> = {
  [ImprovementTargetType.MEMORY_ENGINE]: uiText('memory.engine.title'),
  [ImprovementTargetType.AGENT_PROMPT]: uiText('console.agent.prompt.e26643'),
  [ImprovementTargetType.SKILL]: 'Skill',
  [ImprovementTargetType.AGENCY]: uiText('components.agency.0a20ba'),
  [ImprovementTargetType.MEMORY]: uiText('processing.memory'),
};

const STATUS_LABELS: Record<ImprovementProposalStatus, string> = {
  [ImprovementProposalStatus.PENDING]: uiText('components.pending.87d9a8'),
  [ImprovementProposalStatus.APPLIED]: uiText('components.applied.e89005'),
  [ImprovementProposalStatus.REJECTED]: uiText('components.rejected.23bf35'),
};

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 300,
  display: 'grid',
  placeItems: 'center',
  overflow: 'auto',
  padding: 16,
  background: 'oklch(0.12 0.01 300 / 0.62)',
};

const dialogStyle: CSSProperties = {
  position: 'relative',
  zIndex: 1,
  display: 'flex',
  flexDirection: 'column',
  width: 'min(520px, calc(100vw - 32px))',
  maxHeight: 'calc(100dvh - 32px)',
  overflow: 'hidden',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-lg)',
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg)',
  boxShadow: 'var(--lk-sh-pop)',
  outline: 'none',
};

const bodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  padding: '14px 16px',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const textStyle: CSSProperties = {
  margin: 0,
  fontSize: 13,
  lineHeight: 1.55,
  color: 'var(--lk-fg)',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
};

const codeStyle: CSSProperties = {
  margin: 0,
  padding: 10,
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  fontSize: 11,
  lineHeight: 1.45,
  overflowX: 'auto',
  fontFamily: 'var(--lk-ff-mono)',
  maxHeight: 180,
};

interface ImprovementProposalReviewDialogProps {
  proposal: ImprovementProposalSummary | null;
  isOpen: boolean;
  isApplying?: boolean;
  isRejecting?: boolean;
  actionError?: string | null;
  actionSuccess?: string | null;
  onClose: () => void;
  onApply: () => void;
  onReject: () => void;
}

export function ImprovementProposalReviewDialog({
  proposal,
  isOpen,
  isApplying = false,
  isRejecting = false,
  actionError = null,
  actionSuccess = null,
  onClose,
  onApply,
  onReject,
}: ImprovementProposalReviewDialogProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const idBase = useId();
  const titleId = `${idBase}-title`;
  const isPending = isApplying || isRejecting;
  const canReview = proposal?.status === ImprovementProposalStatus.PENDING;
  const requiresReconciliation = Boolean(proposal?.metadata?.reconciliationRequired);

  useEffect(() => {
    if (!isOpen) return;
    previouslyFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      previouslyFocusedRef.current?.focus();
      previouslyFocusedRef.current = null;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isPending) onClose();
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isOpen, isPending, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => closeButtonRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  if (!isOpen || !proposal) return null;

  const handleClose = () => {
    if (isPending) return;
    onClose();
  };

  return (
    <div style={overlayStyle}>
      <button
        type="button"
        style={{ position: 'absolute', inset: 0, cursor: 'default', border: 0, background: 'transparent' }}
        aria-label={uiText('improvements.close.proposal.review.7b1adf')}
        tabIndex={-1}
        onClick={handleClose}
        disabled={isPending}
      />
      <section ref={dialogRef} style={dialogStyle} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            padding: '14px 16px 12px',
            borderBottom: '1px solid var(--lk-divider)',
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              <Chip>{STATUS_LABELS[proposal.status]}</Chip>
              <Chip>{TARGET_LABELS[proposal.targetType]}</Chip>
            </div>
            <h2 id={titleId} style={{ margin: 0, fontSize: 16, fontWeight: 700, lineHeight: 1.35, color: 'var(--lk-fg)' }}>
              {proposal.title}
            </h2>
            {proposal.targetName ? <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--lk-fg-3)' }}>{proposal.targetName}</p> : null}
          </div>
          <Button
            ref={closeButtonRef}
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={uiText('components.close.7b2006')}
            onClick={handleClose}
            disabled={isPending}
          >
            <Icon name="X" size="sm" />
          </Button>
        </div>

        <div style={bodyStyle}>
          {requiresReconciliation ? <InlineStatus tone="warning">{uiText('processing.reconciliationRequired')}</InlineStatus> : null}
          {actionError ? <InlineStatus tone="error">{actionError}</InlineStatus> : null}
          {actionSuccess ? <InlineStatus tone="success">{actionSuccess}</InlineStatus> : null}

          <CollapsibleCard defaultExpanded title={uiText('components.rationale.45c169')} subtitle={uiText('components.proposal.reason.739801')}>
            <p style={textStyle}>{proposal.rationale?.trim() || uiText('improvements.no.rationale.provided.a33570')}</p>
          </CollapsibleCard>

          {proposal.riskAssessment ? (
            <CollapsibleCard defaultExpanded={false} title={uiText('components.risks.0c0ab1')} subtitle={uiText('components.expected.impact.54db6d')}>
              <p style={textStyle}>{proposal.riskAssessment}</p>
            </CollapsibleCard>
          ) : null}

          {proposal.targetType === ImprovementTargetType.MEMORY_ENGINE ? (
            <CollapsibleCard defaultExpanded title={uiText('memory.engine.evaluation')}>
              <pre style={codeStyle}>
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
            </CollapsibleCard>
          ) : null}
          {proposal.validationPlan ? (
            <CollapsibleCard defaultExpanded={false} title={uiText('chat.validation.a5089c')} subtitle={uiText('improvements.how.to.verify.the.change.56a1a4')}>
              <p style={textStyle}>{proposal.validationPlan}</p>
            </CollapsibleCard>
          ) : null}

          {typeof proposal.proposedChange?.body === 'string' || typeof proposal.proposedChange?.systemPromptDelta === 'string' ? (
            <CollapsibleCard defaultExpanded title={uiText('improvements.proposed.change.ce7c43')}>
              {typeof proposal.proposedChange.path === 'string' ? (
                <p style={textStyle}>
                  {uiText('processing.target')}: {proposal.proposedChange.path}
                </p>
              ) : null}
              <pre style={codeStyle}>{String(proposal.proposedChange.body ?? proposal.proposedChange.systemPromptDelta)}</pre>
              {typeof proposal.proposedChange.expectedVersion === 'string' ? (
                <p style={textStyle}>
                  {uiText('processing.expectedVersion')}: {proposal.proposedChange.expectedVersion}
                </p>
              ) : null}
            </CollapsibleCard>
          ) : null}
          {proposal.metadata?.evidence ? (
            <CollapsibleCard defaultExpanded title={uiText('processing.evidence')}>
              <pre style={codeStyle}>
                {typeof proposal.metadata.evidence === 'string' ? proposal.metadata.evidence : JSON.stringify(proposal.metadata.evidence, null, 2)}
              </pre>
            </CollapsibleCard>
          ) : null}

          <CollapsibleCard
            defaultExpanded={false}
            title={uiText('improvements.proposed.change.ce7c43')}
            subtitle={uiText('improvements.change.payload.7fc00f')}
          >
            <pre style={codeStyle}>{JSON.stringify(proposal.proposedChange ?? {}, null, 2)}</pre>
          </CollapsibleCard>
        </div>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            gap: 8,
            padding: '12px 16px 14px',
            borderTop: '1px solid var(--lk-divider)',
            background: 'var(--lk-bg-2)',
          }}
        >
          <Button variant="ghost" size="sm" onClick={handleClose} disabled={isPending}>
            {canReview ? uiText('components.close.7b2006') : uiText('components.finish.13e7b0')}
          </Button>
          {canReview ? (
            <>
              <Button variant="ghost" size="sm" onClick={onReject} disabled={isPending}>
                {isRejecting ? uiText('components.rejecting.1e80c1') : uiText('components.reject.eedfd1')}
              </Button>
              <Button variant="primary" size="sm" onClick={onApply} disabled={isPending || requiresReconciliation}>
                {isApplying ? uiText('components.applying.b82f84') : uiText('components.apply.4ac3b3')}
              </Button>
            </>
          ) : null}
        </div>
      </section>
    </div>
  );
}
