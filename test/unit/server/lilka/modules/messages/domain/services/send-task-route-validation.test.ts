import { describe, expect, it } from 'bun:test';
import {
  buildSendTaskRouteCatalog,
  normalizeAgencyOutcomeLabel,
  resolveSendTaskTargetStepId,
  validateSendTaskRoute,
} from '@/server/lilka/messages/domain/services/send-task-route-validation';

const catalog = [
  { id: 'step-final', name: 'Finalizado' },
  { id: 'step-fail', name: 'Falha' },
  { id: 'step-review', name: 'Avaliador' },
];

describe('send-task-route-validation', () => {
  it('resolves destinations by step name', () => {
    expect(resolveSendTaskTargetStepId(catalog, 'Finalizado')).toBe('step-final');
    expect(resolveSendTaskTargetStepId(catalog, 'unknown-step')).toBeNull();
  });

  it('requires terminal destinations on task_terminal steps', () => {
    const result = validateSendTaskRoute({
      completionMode: 'task_terminal',
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-final', 'step-fail'],
      targetStepId: 'step-review',
      label: 'concluído',
      catalog,
    });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe('SEND_TASK_TERMINAL_TARGET_REQUIRED');
  });

  it('accepts Finalizado with label on task_terminal steps', () => {
    const result = validateSendTaskRoute({
      completionMode: 'task_terminal',
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-final', 'step-fail'],
      targetStepId: 'Finalizado',
      label: 'concluído',
      catalog,
    });

    expect(result).toEqual({ success: true, resolvedStepId: 'step-final' });
  });

  it('rejects destinations outside allowedNextStepIds', () => {
    const result = validateSendTaskRoute({
      completionMode: 'handoff',
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-review'],
      targetStepId: 'step-final',
      label: 'concluído',
      catalog,
    });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe('SEND_TASK_TERMINAL_TARGET');
  });

  it('builds a catalog that includes terminal steps', () => {
    expect(
      buildSendTaskRouteCatalog({
        agencyWorkflow: { members: [{ stepId: 'step-review', stepName: 'Avaliador' }] },
        finalStepId: 'step-final',
        failStepId: 'step-fail',
      }),
    ).toEqual([
      { id: 'step-review', name: 'Avaliador' },
      { id: 'step-final', name: 'Finalizado' },
      { id: 'step-fail', name: 'Falha' },
    ]);
  });

  it('allows a handoff reviewer to route to finalStepId when explicitly listed in allowedNextStepIds', () => {
    const result = validateSendTaskRoute({
      completionMode: 'handoff',
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-review', 'step-final'],
      targetStepId: 'Completed',
      label: 'completed',
      catalog,
    });

    expect(result).toEqual({ success: true, resolvedStepId: 'step-final' });
  });

  it('resolves EN and PT terminal station names and outcome labels interchangeably', () => {
    const englishCatalog = [
      { id: 'step-final', name: 'Completed' },
      { id: 'step-fail', name: 'Failed' },
    ];
    expect(resolveSendTaskTargetStepId(catalog, 'Completed')).toBe('step-final');
    expect(resolveSendTaskTargetStepId(catalog, 'Failed')).toBe('step-fail');
    expect(resolveSendTaskTargetStepId(englishCatalog, 'Finalizado')).toBe('step-final');
    expect(resolveSendTaskTargetStepId(englishCatalog, 'Falha')).toBe('step-fail');

    expect(normalizeAgencyOutcomeLabel('completed')).toBe('concluído');
    expect(normalizeAgencyOutcomeLabel('done')).toBe('concluído');
    expect(normalizeAgencyOutcomeLabel('concluído')).toBe('concluído');
    expect(normalizeAgencyOutcomeLabel('failed')).toBe('falha');
    expect(normalizeAgencyOutcomeLabel('falha')).toBe('falha');
    expect(normalizeAgencyOutcomeLabel('cancelled')).toBe('cancelado');
    expect(normalizeAgencyOutcomeLabel('cancelado')).toBe('cancelado');
    expect(normalizeAgencyOutcomeLabel('invalid')).toBeNull();
  });

  it('matches station names case-insensitively and prefers allowed destinations while preserving strict allowlist checks', () => {
    const richCatalog = [...catalog, { id: 'step-other-review', name: 'Avaliador' }, { id: 'step-secret', name: 'SecretStation' }];
    const allowedMatch = validateSendTaskRoute({
      completionMode: 'handoff',
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-other-review'],
      targetStepId: '  avaliador  ',
      catalog: richCatalog,
    });
    expect(allowedMatch).toEqual({ success: true, resolvedStepId: 'step-other-review' });

    const unauthorizedByName = validateSendTaskRoute({
      completionMode: 'handoff',
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-review'],
      targetStepId: 'secretstation',
      catalog: richCatalog,
    });
    expect(unauthorizedByName.success).toBe(false);
    if (!unauthorizedByName.success) {
      expect(unauthorizedByName.code).toBe('SEND_TASK_UNAUTHORIZED_TARGET');
      expect(unauthorizedByName.nextStep).toContain('Avaliador (step-review)');
    }
  });

  it('requires a substantive walkthrough when requireTerminalWalkthrough is true for completing a Line, but never for failure, cancel, sub-line, or handoffs', () => {
    const missing = validateSendTaskRoute({
      completionMode: 'task_terminal',
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-final', 'step-fail'],
      targetStepId: 'Finalizado',
      label: 'completed',
      requireTerminalWalkthrough: true,
      catalog,
    });
    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(missing.code).toBe('SEND_TASK_WALKTHROUGH_REQUIRED');
      expect(missing.nextStep).toContain('walkthrough');
    }

    const tooShort = validateSendTaskRoute({
      completionMode: 'task_terminal',
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-final', 'step-fail'],
      targetStepId: 'Finalizado',
      label: 'concluído',
      walkthrough: 'Done.',
      requireTerminalWalkthrough: true,
      catalog,
    });
    expect(tooShort.success).toBe(false);
    if (!tooShort.success) expect(tooShort.code).toBe('SEND_TASK_WALKTHROUGH_REQUIRED');

    const accepted = validateSendTaskRoute({
      completionMode: 'task_terminal',
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-final', 'step-fail'],
      targetStepId: 'Finalizado',
      label: 'completed',
      walkthrough: 'Implemented parser in src/parser.ts and verified with bun test (12/12 passed).',
      requireTerminalWalkthrough: true,
      catalog,
    });
    expect(accepted).toEqual({ success: true, resolvedStepId: 'step-final' });

    // Failure, cancel, subagency_terminal, and intermediate handoffs are NOT blocked
    expect(
      validateSendTaskRoute({
        completionMode: 'task_terminal',
        finalStepId: 'step-final',
        failStepId: 'step-fail',
        allowedNextStepIds: ['step-final', 'step-fail'],
        targetStepId: 'Falha',
        label: 'falha',
        requireTerminalWalkthrough: true,
        catalog,
      }),
    ).toEqual({ success: true, resolvedStepId: 'step-fail' });

    expect(
      validateSendTaskRoute({
        completionMode: 'task_terminal',
        finalStepId: 'step-final',
        failStepId: 'step-fail',
        allowedNextStepIds: ['step-final', 'step-fail'],
        targetStepId: 'Finalizado',
        label: 'cancelado',
        requireTerminalWalkthrough: true,
        catalog,
      }),
    ).toEqual({ success: true, resolvedStepId: 'step-final' });

    expect(
      validateSendTaskRoute({
        completionMode: 'subagency_terminal',
        finalStepId: 'step-final',
        failStepId: 'step-fail',
        allowedNextStepIds: ['step-final', 'step-fail'],
        targetStepId: 'Finalizado',
        label: 'concluído',
        requireTerminalWalkthrough: true,
        catalog,
      }),
    ).toEqual({ success: true, resolvedStepId: 'step-final' });

    expect(
      validateSendTaskRoute({
        completionMode: 'handoff',
        finalStepId: 'step-final',
        failStepId: 'step-fail',
        allowedNextStepIds: ['step-review'],
        targetStepId: 'Avaliador',
        requireTerminalWalkthrough: true,
        catalog,
      }),
    ).toEqual({ success: true, resolvedStepId: 'step-review' });
  });

  it('enforces mandatory walkthrough on Completed while permitting rework to Executor and failure to Failed for a normal QualityReviewer station', () => {
    const reviewerCatalog = [
      { id: 'step-exec', name: 'Executor' },
      { id: 'step-final', name: 'Completed' },
      { id: 'step-fail', name: 'Failed' },
    ];
    const allowed = ['step-exec', 'step-final', 'step-fail'];

    // 1. Completed without walkthrough -> rejected
    const missingWalkthrough = validateSendTaskRoute({
      completionMode: 'handoff',
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: allowed,
      targetStepId: 'Completed',
      label: 'concluído',
      requireTerminalWalkthrough: true,
      catalog: reviewerCatalog,
    });
    expect(missingWalkthrough.success).toBe(false);
    if (!missingWalkthrough.success) expect(missingWalkthrough.code).toBe('SEND_TASK_WALKTHROUGH_REQUIRED');

    // 2. Completed with walkthrough -> accepted
    expect(
      validateSendTaskRoute({
        completionMode: 'handoff',
        finalStepId: 'step-final',
        failStepId: 'step-fail',
        allowedNextStepIds: allowed,
        targetStepId: 'Completed',
        label: 'concluído',
        walkthrough: 'Verified src/app.ts and test/app.test.ts (24/24 passing, 0 lint errors).',
        requireTerminalWalkthrough: true,
        catalog: reviewerCatalog,
      }),
    ).toEqual({ success: true, resolvedStepId: 'step-final' });

    // 3. Rework back to Executor -> accepted without walkthrough or label
    expect(
      validateSendTaskRoute({
        completionMode: 'handoff',
        finalStepId: 'step-final',
        failStepId: 'step-fail',
        allowedNextStepIds: allowed,
        targetStepId: 'Executor',
        requireTerminalWalkthrough: true,
        catalog: reviewerCatalog,
      }),
    ).toEqual({ success: true, resolvedStepId: 'step-exec' });

    // 4. Failed with label -> accepted without walkthrough
    expect(
      validateSendTaskRoute({
        completionMode: 'handoff',
        finalStepId: 'step-final',
        failStepId: 'step-fail',
        allowedNextStepIds: allowed,
        targetStepId: 'Failed',
        label: 'falha',
        requireTerminalWalkthrough: true,
        catalog: reviewerCatalog,
      }),
    ).toEqual({ success: true, resolvedStepId: 'step-fail' });
  });

  it('blocks routing to Completed when continuousLoop is enabled while still allowing loop handoffs and Failed', () => {
    const blocked = validateSendTaskRoute({
      completionMode: 'handoff',
      continuousLoop: true,
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-impl', 'step-fail'],
      targetStepId: 'Completed',
      label: 'concluído',
      walkthrough: 'Trying to finish a continuous loop line prematurely.',
      catalog,
    });
    expect(blocked.success).toBe(false);
    if (!blocked.success) {
      expect(blocked.code).toBe('SEND_TASK_CONTINUOUS_LOOP_NO_COMPLETE');
    }

    const loopHandoff = validateSendTaskRoute({
      completionMode: 'handoff',
      continuousLoop: true,
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-review', 'step-fail'],
      targetStepId: 'step-review',
      catalog,
    });
    expect(loopHandoff).toEqual({ success: true, resolvedStepId: 'step-review' });

    const failRoute = validateSendTaskRoute({
      completionMode: 'handoff',
      continuousLoop: true,
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-impl', 'step-fail'],
      targetStepId: 'Failed',
      label: 'falha',
      catalog,
    });
    expect(failRoute).toEqual({ success: true, resolvedStepId: 'step-fail' });
  });

  it('resolves formatted "Name (uuid)" and "uuid (Name)" labels copied verbatim from line_context', () => {
    const withParenthesizedId = validateSendTaskRoute({
      completionMode: 'handoff',
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-review', 'step-fail'],
      targetStepId: 'Review (step-review)',
      catalog,
    });
    expect(withParenthesizedId).toEqual({ success: true, resolvedStepId: 'step-review' });

    const withOwnerAnnotation = validateSendTaskRoute({
      completionMode: 'handoff',
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-review', 'step-fail'],
      targetStepId: 'Review (step-review) [owner: EngineReviewer]',
      catalog,
    });
    expect(withOwnerAnnotation).toEqual({ success: true, resolvedStepId: 'step-review' });

    const withIdFirst = validateSendTaskRoute({
      completionMode: 'handoff',
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      allowedNextStepIds: ['step-review', 'step-fail'],
      targetStepId: 'step-review (Review)',
      catalog,
    });
    expect(withIdFirst).toEqual({ success: true, resolvedStepId: 'step-review' });
  });
});
