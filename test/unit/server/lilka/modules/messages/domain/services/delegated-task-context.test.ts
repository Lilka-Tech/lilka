import { describe, expect, it } from 'bun:test';
import { buildDelegatedTaskContext } from '@/server/lilka/messages/domain/services/delegated-task-context';

describe('delegated workflow context', () => {
  it('separates parent objective, received input and trusted local execution identity', () => {
    const context = buildDelegatedTaskContext({
      taskId: 'task-a',
      stepId: 'child-step',
      stepName: 'Review',
      originalObjective: 'Delegate to review agency',
      receivedInput: 'Review marker A',
    });
    expect(context).toContain('already invoked this sub-line');
    expect(context).toContain('Current station: child-step (Review)');
    expect(context).toContain('<original_objective_background>\nDelegate to review agency\n</original_objective_background>');
    expect(context).toContain('<received_input>\nReview marker A\n</received_input>');
    expect(context.match(/Delegate to review agency/g)).toHaveLength(1);
    expect(context).not.toContain('task-b');
  });
});
