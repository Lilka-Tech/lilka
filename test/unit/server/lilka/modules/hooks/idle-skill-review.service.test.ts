import { describe, expect, it } from 'bun:test';
import { IdleSkillReviewService } from '@/server/lilka/hooks/domain/services/idle-skill-review.service';

describe('idle skill library review', () => {
  it('deduplicates the owner scope and waits for the idle deadline', async () => {
    const service = new IdleSkillReviewService();
    const seen: string[] = [];
    service.schedule(
      'user:project:agent',
      async () => {
        seen.push('old');
      },
      0,
    );
    service.schedule(
      'user:project:agent',
      async () => {
        seen.push('latest');
      },
      10,
    );
    await service.drain(IdleSkillReviewService.IDLE_MS);
    expect(seen).toEqual([]);
    await service.drain(IdleSkillReviewService.IDLE_MS + 10);
    await service.drain(Number.MAX_SAFE_INTEGER);
    expect(seen).toEqual(['latest']);
  });

  it('preserves other scopes and pauses while a user run is active', async () => {
    const service = new IdleSkillReviewService();
    const seen: string[] = [];
    service.schedule(
      'project-a',
      async () => {
        seen.push('a');
      },
      0,
    );
    service.schedule(
      'project-b',
      async () => {
        seen.push('b');
      },
      0,
    );
    service.activity('conversation-run', true);
    await service.drain(Number.MAX_SAFE_INTEGER);
    expect(seen).toEqual([]);
    service.finished('conversation-run');
    await service.drain(Number.MAX_SAFE_INTEGER);
    await service.drain(Number.MAX_SAFE_INTEGER);
    expect(seen).toEqual(['a', 'b']);
  });

  it('aborts running review on new activity and does not retry it automatically', async () => {
    const service = new IdleSkillReviewService();
    let started!: () => void;
    const began = new Promise<void>((resolve) => {
      started = resolve;
    });
    let calls = 0;
    service.schedule(
      'scope',
      async (signal) => {
        calls++;
        started();
        await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
        expect(signal.aborted).toBe(true);
      },
      0,
    );
    const drain = service.drain(Number.MAX_SAFE_INTEGER);
    await began;
    service.activity('next', true);
    await drain;
    service.finished('next');
    await service.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toBe(1);
  });

  it('rejects stale closures that finish scheduling after new user activity', async () => {
    const service = new IdleSkillReviewService();
    const generation = service.generation;
    service.activity('new-run', true);
    let calls = 0;
    service.schedule(
      'stale',
      async () => {
        calls++;
      },
      0,
      generation,
    );
    service.finished('new-run');
    await service.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toBe(0);
  });

  it('clears pending work on shutdown', async () => {
    const service = new IdleSkillReviewService();
    let calls = 0;
    service.schedule(
      'scope',
      async () => {
        calls++;
      },
      0,
    );
    service.clear();
    await service.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toBe(0);
  });
});
