import { describe, expect, it } from 'bun:test';
import { ReviewRouterService } from '@/server/lilka/video-editing/domain/services/review-router.service';

describe('ReviewRouterService', () => {
  const router = new ReviewRouterService();

  it('returns approved routing when review passes', () => {
    const decision = router.route({ version: 1, approved: true }, 3);
    expect(decision.approved).toBe(true);
    expect(decision.targets).toEqual([]);
  });

  it('collects repair targets from issue types', () => {
    const decision = router.route(
      {
        version: 1,
        approved: false,
        iteration: 1,
        issues: [
          { type: 'visual', description: 'Late diagram', severity: 'medium' },
          { type: 'audio', description: 'Level drop', severity: 'high' },
        ],
      },
      3,
    );

    expect(decision.approved).toBe(false);
    expect(decision.targets).toEqual(['visuals', 'audio']);
    expect(decision.primaryTarget).toBe('audio');
  });

  it('forces delivery when iteration budget is exhausted', () => {
    const decision = router.route(
      {
        version: 1,
        approved: false,
        iteration: 3,
        issues: [{ type: 'edit', description: 'Still rough', severity: 'low' }],
      },
      3,
    );

    expect(decision.approved).toBe(true);
    expect(decision.review.summary).toContain('Limite de iterações');
  });
});
