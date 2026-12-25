import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { MessageResponse } from '@/client/lilka/components/vendor/ai-elements';
import type { PendingHumanGateDestinationLike, PendingHumanGateLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { LineCommentLike } from '@/client/lilka/features/task-workflow/utils/lineExecutionModel';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './HumanGateReviewPanel.module.css';

export interface HumanGateReviewPanelProps {
  taskId: string;
  gate: PendingHumanGateLike;
  comments?: LineCommentLike[];
  onResolved?: () => void;
  onCommentPosted?: () => void;
}

function defaultDestination(destinations: PendingHumanGateDestinationLike[]): PendingHumanGateDestinationLike | undefined {
  return destinations.find((dest) => !dest.isReturn && dest.stepKind !== 'fail') ?? destinations.find((dest) => dest.stepKind === 'final') ?? destinations[0];
}

function destinationDirectionGlyph(dest: PendingHumanGateDestinationLike): string {
  if (dest.stepKind === 'final') return '✓';
  if (dest.stepKind === 'fail') return '✕';
  if (dest.isReturn) return '↩';
  return '→';
}

function defaultTerminalLabel(dest: PendingHumanGateDestinationLike | undefined): 'concluído' | 'falha' | 'cancelado' {
  if (dest?.stepKind === 'fail') return 'falha';
  return 'concluído';
}

export function HumanGateReviewPanel({ taskId, gate, comments = [], onResolved, onCommentPosted }: HumanGateReviewPanelProps) {
  const initialDest = useMemo(() => defaultDestination(gate.destinations), [gate.destinations]);
  const [targetStepId, setTargetStepId] = useState<string>(initialDest?.id ?? '');
  const [instruction, setInstruction] = useState('');
  const [observations, setObservations] = useState('');
  const [artifactsText, setArtifactsText] = useState('');
  const [verification, setVerification] = useState('');
  const [walkthrough, setWalkthrough] = useState(gate.suggestedWalkthrough ?? '');
  const [label, setLabel] = useState<'concluído' | 'falha' | 'cancelado'>(defaultTerminalLabel(initialDest));
  const [commentBody, setCommentBody] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const nextDest = defaultDestination(gate.destinations);
    setTargetStepId(nextDest?.id ?? '');
    setLabel(defaultTerminalLabel(nextDest));
    setWalkthrough(gate.suggestedWalkthrough ?? '');
  }, [gate.destinations, gate.suggestedWalkthrough]);

  const utils = trpc.useUtils();
  const resolveMutation = trpc.taskRouter.resolveHumanGate.useMutation({
    onSuccess: () => {
      setErrorMessage(null);
      void utils.taskRouter.queryTaskById.invalidate({ id: taskId });
      void utils.taskRouter.queryTaskExecutionTimeline.invalidate({ taskId });
      void utils.taskRouter.queryTaskComments.invalidate({ taskId });
      void utils.notificationRouter.queryNotifications.invalidate();
      void utils.notificationRouter.countUnread.invalidate();
      onResolved?.();
    },
    onError: (err) => {
      setErrorMessage(err.message);
    },
  });

  const commentMutation = trpc.taskRouter.postTaskComment.useMutation({
    onSuccess: () => {
      setCommentBody('');
      void utils.taskRouter.queryTaskComments.invalidate({ taskId });
      onCommentPosted?.();
    },
    onError: (err) => {
      setErrorMessage(err.message);
    },
  });

  const selectedDest = gate.destinations.find((dest) => dest.id === targetStepId);
  const isTerminalSelected = Boolean(selectedDest?.isTerminal);
  const isFinalSelected = selectedDest?.stepKind === 'final';

  const handleSelectDestination = (dest: PendingHumanGateDestinationLike) => {
    setTargetStepId(dest.id);
    if (dest.isTerminal) {
      setLabel(defaultTerminalLabel(dest));
    }
    if (dest.stepKind === 'final' && !walkthrough.trim() && gate.suggestedWalkthrough) {
      setWalkthrough(gate.suggestedWalkthrough);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!targetStepId || !instruction.trim()) return;
    setErrorMessage(null);

    const parsedArtifacts = artifactsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    resolveMutation.mutate({
      taskId,
      targetStepId,
      instruction: instruction.trim(),
      ...(observations.trim() ? { observations: observations.trim() } : {}),
      ...(parsedArtifacts.length > 0 ? { artifacts: parsedArtifacts } : {}),
      ...(verification.trim() ? { verification: verification.trim() } : {}),
      ...(isFinalSelected && walkthrough.trim() ? { walkthrough: walkthrough.trim() } : {}),
      ...(isTerminalSelected ? { label } : {}),
    });
  };

  const handlePostComment = () => {
    const trimmed = commentBody.trim();
    if (!trimmed) return;
    setErrorMessage(null);
    commentMutation.mutate({ taskId, body: trimmed });
  };

  const hasExtraEvidence = Boolean(gate.receivedHandoff.rawInput && gate.receivedHandoff.rawInput.trim() !== gate.receivedHandoff.instruction.trim());

  return (
    <section className={styles.panel} data-testid="human-gate-review-panel" aria-label={uiText('lines.humanGate.title')}>
      <div className={styles.header}>
        <div className={styles.headerTitleGroup}>
          <span className={styles.badge}>
            <Icon name="User" size="sm" aria-hidden="true" />
            <span>{uiText('lines.humanGate.title')}</span>
          </span>
        </div>
      </div>

      {gate.stepDescription ? <p className={styles.description}>{gate.stepDescription}</p> : null}

      <div className={styles.handoffBox}>
        <span className={styles.sectionLabel}>
          {uiText('lines.humanGate.fromStation')} {gate.receivedHandoff.fromStationName ?? 'Line'}
        </span>
        <MessageResponse>{gate.receivedHandoff.instruction}</MessageResponse>

        {gate.receivedHandoff.observations ? (
          <div>
            <span className={styles.sectionLabel}>{uiText('lines.humanGate.observationsLabel')}</span>
            <MessageResponse>{gate.receivedHandoff.observations}</MessageResponse>
          </div>
        ) : null}

        {gate.receivedHandoff.artifacts?.length ? (
          <div className={styles.metaRow}>
            {gate.receivedHandoff.artifacts.map((artifact) => (
              <span key={artifact} className={styles.artifactChip}>
                <Icon name="Paperclip" size="sm" aria-hidden="true" />
                <span>{artifact}</span>
              </span>
            ))}
          </div>
        ) : null}

        {gate.receivedHandoff.verification ? (
          <div>
            <span className={styles.sectionLabel}>{uiText('lines.humanGate.verificationLabel')}</span>
            <MessageResponse>{gate.receivedHandoff.verification}</MessageResponse>
          </div>
        ) : null}

        {hasExtraEvidence ? (
          <details className={styles.detailsBlock}>
            <summary className={styles.detailsSummary}>{uiText('lines.humanGate.evidenceToggle')}</summary>
            <pre className={styles.evidencePre}>{gate.receivedHandoff.rawInput}</pre>
          </details>
        ) : null}
      </div>

      <form className={styles.form} onSubmit={handleSubmit}>
        <div className={styles.field}>
          <span className={styles.sectionLabel}>{uiText('lines.humanGate.destinationLabel')}</span>
          {gate.destinations.length === 0 ? (
            <div role="alert" className={styles.errorBanner}>
              {uiText('lines.humanGate.noDestinations')}
            </div>
          ) : (
            <fieldset className={styles.destinationsGrid} aria-label={uiText('lines.humanGate.destinationLabel')}>
              {gate.destinations.map((dest) => {
                const selected = dest.id === targetStepId;
                const buttonClass = [
                  styles.destinationButton,
                  selected ? styles.destinationButtonSelected : '',
                  dest.isReturn ? styles.destinationButtonReturn : '',
                  dest.stepKind === 'fail' ? styles.destinationButtonFail : '',
                  dest.stepKind === 'final' ? styles.destinationButtonFinal : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <button
                    key={dest.id}
                    type="button"
                    aria-pressed={selected}
                    className={buttonClass}
                    disabled={resolveMutation.isPending}
                    onClick={() => handleSelectDestination(dest)}
                  >
                    <span aria-hidden="true">{destinationDirectionGlyph(dest)}</span>
                    <span>{dest.name}</span>
                  </button>
                );
              })}
            </fieldset>
          )}
        </div>

        <label className={styles.field}>
          <span className={styles.sectionLabel}>{uiText('lines.humanGate.instructionLabel')}</span>
          <textarea
            className={styles.textarea}
            rows={3}
            required
            placeholder={uiText('lines.humanGate.instructionPlaceholder')}
            value={instruction}
            disabled={resolveMutation.isPending}
            onChange={(event) => setInstruction(event.target.value)}
          />
        </label>

        <details className={styles.detailsBlock}>
          <summary className={styles.detailsSummary}>{uiText('lines.humanGate.advancedToggle')}</summary>
          <div className={styles.advancedBody}>
            <label className={styles.field}>
              <span className={styles.sectionLabel}>{uiText('lines.humanGate.observationsLabel')}</span>
              <textarea
                className={styles.textarea}
                rows={2}
                placeholder={uiText('lines.humanGate.observationsPlaceholder')}
                value={observations}
                disabled={resolveMutation.isPending}
                onChange={(event) => setObservations(event.target.value)}
              />
            </label>

            <label className={styles.field}>
              <span className={styles.sectionLabel}>{uiText('lines.humanGate.artifactsLabel')}</span>
              <textarea
                className={styles.textarea}
                rows={2}
                placeholder={uiText('lines.humanGate.artifactsPlaceholder')}
                value={artifactsText}
                disabled={resolveMutation.isPending}
                onChange={(event) => setArtifactsText(event.target.value)}
              />
            </label>

            <label className={styles.field}>
              <span className={styles.sectionLabel}>{uiText('lines.humanGate.verificationLabel')}</span>
              <textarea
                className={styles.textarea}
                rows={2}
                placeholder={uiText('lines.humanGate.verificationPlaceholder')}
                value={verification}
                disabled={resolveMutation.isPending}
                onChange={(event) => setVerification(event.target.value)}
              />
            </label>

            {isTerminalSelected ? (
              <label className={styles.field}>
                <span className={styles.sectionLabel}>{uiText('lines.humanGate.labelLabel')}</span>
                <select
                  className={styles.select}
                  value={label}
                  disabled={resolveMutation.isPending}
                  onChange={(event) => setLabel(event.target.value as 'concluído' | 'falha' | 'cancelado')}
                >
                  <option value="concluído">concluído</option>
                  <option value="falha">falha</option>
                  <option value="cancelado">cancelado</option>
                </select>
              </label>
            ) : null}

            {isFinalSelected ? (
              <label className={styles.field}>
                <span className={styles.sectionLabel}>{uiText('lines.humanGate.walkthroughLabel')}</span>
                <textarea
                  className={styles.textarea}
                  rows={4}
                  placeholder={uiText('lines.humanGate.walkthroughPlaceholder')}
                  value={walkthrough}
                  disabled={resolveMutation.isPending}
                  onChange={(event) => setWalkthrough(event.target.value)}
                />
              </label>
            ) : null}
          </div>
        </details>

        {errorMessage ? (
          <div role="alert" className={styles.errorBanner}>
            {errorMessage}
          </div>
        ) : null}

        <div className={styles.actionsRow}>
          <Button type="submit" variant="primary" size="sm" disabled={resolveMutation.isPending || !targetStepId || !instruction.trim()}>
            {resolveMutation.isPending ? uiText('lines.humanGate.submitting') : uiText('lines.humanGate.submit')}
          </Button>
        </div>
      </form>

      <div className={styles.commentsSection}>
        <span className={styles.sectionLabel}>
          {uiText('lines.humanGate.commentsTitle')} ({comments.length})
        </span>
        {comments.length > 0 ? (
          <div className={styles.commentList}>
            {comments.map((comment) => (
              <div key={comment.id} className={styles.commentItem}>
                <div className={styles.commentMeta}>
                  <strong>{comment.authorName ?? (comment.authorType === 'user' ? 'Human' : 'Agente')}</strong>
                </div>
                <MessageResponse>{comment.body}</MessageResponse>
              </div>
            ))}
          </div>
        ) : null}
        <div className={styles.commentComposer}>
          <textarea
            className={`${styles.textarea} ${styles.commentInput}`}
            rows={1}
            placeholder={uiText('lines.humanGate.commentPlaceholder')}
            value={commentBody}
            disabled={commentMutation.isPending}
            onChange={(event) => setCommentBody(event.target.value)}
          />
          <Button type="button" variant="default" size="sm" disabled={commentMutation.isPending || !commentBody.trim()} onClick={handlePostComment}>
            {uiText('lines.humanGate.commentSubmit')}
          </Button>
        </div>
      </div>
    </section>
  );
}
