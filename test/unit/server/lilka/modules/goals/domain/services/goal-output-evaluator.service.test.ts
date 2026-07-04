import { describe, expect, it } from 'bun:test';
import { GoalOutputEvaluator } from '@/server/lilka/goals/domain/services/goal-output-evaluator.service';

describe('GoalOutputEvaluator', () => {
  const evaluator = new GoalOutputEvaluator();

  it('marks explicit goal_status complete as complete', () => {
    const result = evaluator.evaluate('Work finished.\ngoal_status: complete\ngoal_summary: shipped');

    expect(result.decision).toBe('complete');
    expect(result.summary).toBe('shipped');
  });

  it('marks blocked output as blocked', () => {
    const result = evaluator.evaluate('goal_status: blocked\ngoal_summary: missing credentials');

    expect(result.decision).toBe('blocked');
    expect(result.reason).toContain('missing credentials');
  });

  it('continues when no terminal marker is present', () => {
    const result = evaluator.evaluate('Implemented the first pass and found follow-up work.');

    expect(result.decision).toBe('continue');
  });

  it('parses JSON status markers', () => {
    const result = evaluator.evaluate('{"goalStatus":"completed","summary":"done"}');

    expect(result.decision).toBe('complete');
    expect(result.summary).toBe('done');
  });
});
