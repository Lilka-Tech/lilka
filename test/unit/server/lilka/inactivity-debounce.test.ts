import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { InactivityDebounceService } from '@/server/lilka/scheduler/domain/services/inactivity-debounce.service';

function createDebounce(): InactivityDebounceService {
  const instance = new (InactivityDebounceService as any)();
  (instance as any).logger = { info: () => {}, debug: () => {}, error: () => {}, warn: () => {} };
  return instance;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('InactivityDebounceService (shared singleton, per-callback timeouts)', () => {
  let debounce: InactivityDebounceService;

  beforeEach(() => {
    debounce = createDebounce();
  });

  afterEach(() => {
    debounce.dispose();
  });

  describe('register()', () => {
    it('registers a callback with a timeout', () => {
      debounce.register(5, true, async () => {});
      expect(debounce.getRegistrationCount()).toBe(1);
    });

    it('does not register if enabled=false', () => {
      debounce.register(5, false, async () => {});
      expect(debounce.getRegistrationCount()).toBe(0);
    });

    it('re-register replaces previous registration for same callback', () => {
      const cb = async () => {};
      debounce.register(5, true, cb);
      debounce.register(10, true, cb);
      expect(debounce.getRegistrationCount()).toBe(1);
    });

    it('supports multiple independent callbacks', () => {
      debounce.register(5, true, async () => {});
      debounce.register(10, true, async () => {});
      expect(debounce.getRegistrationCount()).toBe(2);
    });
  });

  describe('resetTimer() — shared reset trigger', () => {
    it('starts individual timers for all registered callbacks', () => {
      const cb1 = async () => {};
      const cb2 = async () => {};
      debounce.register(5, true, cb1);
      debounce.register(10, true, cb2);
      debounce.resetTimer();
      expect(debounce.hasActiveTimer(cb1)).toBe(true);
      expect(debounce.hasActiveTimer(cb2)).toBe(true);
    });

    it('does nothing when globally disabled', () => {
      const cb = async () => {};
      debounce.register(5, true, cb);
      debounce.setEnabled(false);
      debounce.resetTimer();
      expect(debounce.hasActiveTimer(cb)).toBe(false);
    });

    it('resetting clears previous timers and starts new ones (debounce)', () => {
      const cb = async () => {};
      debounce.register(5, true, cb);
      debounce.resetTimer();
      debounce.resetTimer(); // should not cause double-fire
      expect(debounce.hasActiveTimer(cb)).toBe(true);
    });
  });

  describe('per-callback timeouts', () => {
    it('callback with shorter timeout fires first', async () => {
      const order: string[] = [];
      const fast = async () => {
        order.push('fast');
      };
      const slow = async () => {
        order.push('slow');
      };

      // Manually set timeoutMs via register — use tiny values for testing
      (debounce as any).registrations = [];
      (debounce as any).registrations.push({ callback: fast, timeoutMs: 30 });
      (debounce as any).registrations.push({ callback: slow, timeoutMs: 100 });

      debounce.resetTimer();
      await wait(60);
      expect(order).toEqual(['fast']);
      await wait(80);
      expect(order).toEqual(['fast', 'slow']);
    });

    it('resetTimer resets ALL callbacks regardless of individual timeouts', async () => {
      let fastFired = false;
      let slowFired = false;
      const fast = async () => {
        fastFired = true;
      };
      const slow = async () => {
        slowFired = true;
      };

      (debounce as any).registrations = [
        { callback: fast, timeoutMs: 40 },
        { callback: slow, timeoutMs: 80 },
      ];

      debounce.resetTimer();
      await wait(20);
      debounce.resetTimer(); // resets both

      await wait(30);
      expect(fastFired).toBe(false); // fast was reset, only 30ms since reset
      expect(slowFired).toBe(false);

      await wait(30); // 60ms since last reset
      expect(fastFired).toBe(true); // fast's 40ms elapsed
      expect(slowFired).toBe(false); // slow still waiting

      await wait(40); // 100ms since last reset
      expect(slowFired).toBe(true);
    });
  });

  describe('no timer on boot', () => {
    it('no timers are active after register without resetTimer', () => {
      const cb = async () => {};
      debounce.register(5, true, cb);
      expect(debounce.hasActiveTimer(cb)).toBe(false);
    });

    it('callbacks only fire after first user interaction (resetTimer)', async () => {
      let fired = false;
      const cb = async () => {
        fired = true;
      };
      (debounce as any).registrations = [{ callback: cb, timeoutMs: 20 }];
      // No resetTimer called — simulating boot state
      await wait(50);
      expect(fired).toBe(false);
      // Now user interacts
      debounce.resetTimer();
      await wait(40);
      expect(fired).toBe(true);
    });
  });

  describe('error isolation', () => {
    it('one failing callback does not prevent others', async () => {
      let secondFired = false;
      const failing = async () => {
        throw new Error('boom');
      };
      const working = async () => {
        secondFired = true;
      };

      (debounce as any).registrations = [
        { callback: failing, timeoutMs: 20 },
        { callback: working, timeoutMs: 20 },
      ];

      debounce.resetTimer();
      await wait(50);
      expect(secondFired).toBe(true);
    });
  });

  describe('unregister()', () => {
    it('removes callback and clears its timer', () => {
      const cb = async () => {};
      debounce.register(5, true, cb);
      debounce.resetTimer();
      expect(debounce.hasActiveTimer(cb)).toBe(true);
      debounce.unregister(cb);
      expect(debounce.hasActiveTimer(cb)).toBe(false);
      expect(debounce.getRegistrationCount()).toBe(0);
    });
  });

  describe('dispose()', () => {
    it('clears all timers and registrations', () => {
      debounce.register(5, true, async () => {});
      debounce.register(10, true, async () => {});
      debounce.resetTimer();
      debounce.dispose();
      expect(debounce.getRegistrationCount()).toBe(0);
    });
  });
});
