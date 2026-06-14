import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

interface RegisteredCallback {
  callback: () => Promise<void>;
  timeoutMs: number;
}

/**
 * Shared singleton debounce service. All user interactions reset the timer.
 * Each registered callback can have its own timeout — when the user goes inactive,
 * each callback fires independently when ITS configured timeout elapses.
 */
@Injectable()
export class InactivityDebounceService implements OnApplicationShutdown {
  private timers = new Map<() => Promise<void>, ReturnType<typeof setTimeout>>();
  private registrations: RegisteredCallback[] = [];
  private enabled = true;

  constructor(
    @InjectPinoLogger(InactivityDebounceService.name)
    private readonly logger: PinoLogger,
  ) {}

  onApplicationShutdown() {
    this.dispose();
  }

  /**
   * Register a callback with its own timeout. When `resetTimer()` is called,
   * all registered callbacks get their individual timers reset.
   */
  register(timeoutMinutes: number, enabled: boolean, callback: () => Promise<void>): void {
    this.unregister(callback);
    if (!enabled) return;
    const reg: RegisteredCallback = { callback, timeoutMs: Math.max(1, timeoutMinutes) * 60_000 };
    this.registrations.push(reg);
    this.logger.info(`Registered callback: timeout=${timeoutMinutes}min`);
  }

  /** Remove a previously registered callback */
  unregister(callback: () => Promise<void>): void {
    this.registrations = this.registrations.filter((r) => r.callback !== callback);
    const timer = this.timers.get(callback);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(callback);
    }
  }

  /**
   * Reset all timers. Called on every user interaction.
   * Each callback gets its own setTimeout with its configured timeout.
   */
  resetTimer(): void {
    if (!this.enabled) return;
    for (const reg of this.registrations) {
      const existing = this.timers.get(reg.callback);
      if (existing) clearTimeout(existing);
      this.timers.set(
        reg.callback,
        setTimeout(() => this.fire(reg), reg.timeoutMs),
      );
    }
    this.logger.debug(`Timers reset for ${this.registrations.length} callbacks`);
  }

  /** Update global enabled state */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clearAllTimers();
  }

  dispose(): void {
    this.clearAllTimers();
    this.registrations = [];
    this.logger.info('Disposed');
  }

  /** Exposed for testing */
  getRegistrationCount(): number {
    return this.registrations.length;
  }

  /** Exposed for testing */
  hasActiveTimer(callback: () => Promise<void>): boolean {
    return this.timers.has(callback);
  }

  private clearAllTimers(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  private async fire(reg: RegisteredCallback): Promise<void> {
    this.timers.delete(reg.callback);
    this.logger.info(`Inactivity timeout expired for callback (${reg.timeoutMs / 60_000}min)`);
    try {
      await reg.callback();
    } catch (error) {
      this.logger.error(`Callback failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
