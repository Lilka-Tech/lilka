import { expect, it } from 'bun:test';
import { goalErrorMessage, parseGoalSlashCommand } from '@/client/lilka/features/chat/goalCommand';

it('parses the goal command surface', () => {
  expect(parseGoalSlashCommand('/goal ship the checkout fix')).toEqual({ kind: 'start', objective: 'ship the checkout fix' });
  expect(parseGoalSlashCommand('/goal')).toEqual({ kind: 'view' });
  expect(parseGoalSlashCommand('/goals ship it')).toBeNull();
  expect(parseGoalSlashCommand('/goal pause')).toEqual({ kind: 'control', action: 'pause' });
  expect(parseGoalSlashCommand('/goal pausar')).toEqual({ kind: 'control', action: 'pause' });
  expect(parseGoalSlashCommand('/goal retomar')).toEqual({ kind: 'control', action: 'resume' });
  expect(parseGoalSlashCommand('/goal concluído')).toEqual({ kind: 'control', action: 'complete' });
  expect(parseGoalSlashCommand('/goal limpar')).toEqual({ kind: 'control', action: 'clear' });
  expect(parseGoalSlashCommand('/goal status')).toEqual({ kind: 'view' });
});

it('maps known goal error codes to their localized messages', () => {
  expect(goalErrorMessage('GOAL_REQUIRES_HARNESS_SHARING')).not.toBe('GOAL_REQUIRES_HARNESS_SHARING');
  expect(goalErrorMessage('GOAL_ALREADY_ACTIVE')).not.toBe('GOAL_ALREADY_ACTIVE');
  expect(goalErrorMessage('SOMETHING_ELSE')).toBe('SOMETHING_ELSE');
});
