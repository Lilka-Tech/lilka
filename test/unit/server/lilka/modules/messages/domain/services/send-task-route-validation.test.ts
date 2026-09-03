import { describe, expect, it } from 'bun:test';
import {
  buildSendTaskRouteCatalog,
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
});
