import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { IdleTimerRegistryContract } from '../contracts/idle-timer-registry.contract';
import { type IdleTimerTickEvent, IdleTimerTickHandlerContract } from '../contracts/idle-timer-tick-handler.contract';
import { parseDuration } from '../helpers/parse-duration.helper';

type TimerEntry = {
  timer: ReturnType<typeof setTimeout>;
  durationMs: number;
  duration: string;
};

@Injectable()
export class IdleTimerManagerService extends IdleTimerRegistryContract implements OnApplicationShutdown {
  private readonly entries = new Map<string, TimerEntry>();

  constructor(
    @InjectPinoLogger(IdleTimerManagerService.name)
    private readonly logger: PinoLogger,
    private readonly moduleRef: ModuleRef,
  ) {
    super();
  }

  register(subscriberId: string, duration: string): void {
    if (this.entries.has(subscriberId)) {
      this.logger.warn({ subscriberId }, 'Idle timer already registered, skipping');
      return;
    }

    const durationMs = parseDuration(duration);
    if (!durationMs) {
      this.logger.error({ subscriberId, duration }, 'Invalid idle duration, skipping registration');
      return;
    }

    this.startTimer(subscriberId, duration, durationMs);
  }

  update(subscriberId: string, duration: string): void {
    this.unregister(subscriberId);

    const durationMs = parseDuration(duration);
    if (!durationMs) {
      this.logger.error({ subscriberId, duration }, 'Invalid idle duration, skipping update');
      return;
    }

    this.startTimer(subscriberId, duration, durationMs);
  }

  unregister(subscriberId: string): void {
    const entry = this.entries.get(subscriberId);
    if (entry) {
      clearTimeout(entry.timer);
      this.entries.delete(subscriberId);
    }
  }

  resetAll(): void {
    for (const [subscriberId, entry] of this.entries) {
      clearTimeout(entry.timer);
      const timer = setTimeout(() => this.onExpired(subscriberId), entry.durationMs);
      entry.timer = timer;
    }
  }

  onApplicationShutdown(): void {
    this.logger.info({ activeCount: this.entries.size }, 'Stopping idle timers');
    for (const entry of this.entries.values()) {
      clearTimeout(entry.timer);
    }
    this.entries.clear();
    this.logger.info('Idle timers stopped');
  }

  private startTimer(subscriberId: string, duration: string, durationMs: number): void {
    const timer = setTimeout(() => this.onExpired(subscriberId), durationMs);
    this.entries.set(subscriberId, { timer, durationMs, duration });
    this.logger.info({ subscriberId, duration, durationMs }, 'Idle timer registered');
  }

  private onExpired(subscriberId: string): void {
    this.entries.delete(subscriberId);

    const event: IdleTimerTickEvent = { subscriberId };
    const tickHandler = this.resolveTickHandler();

    if (!tickHandler) {
      this.logger.debug(event, 'Idle timer expired with no handler registered');
      return;
    }

    void Promise.resolve(tickHandler.handle(event)).catch((error) => {
      this.logger.error({ ...event, error: error instanceof Error ? error.message : String(error) }, 'Idle timer tick handler failed');
    });
  }

  private resolveTickHandler(): IdleTimerTickHandlerContract | null {
    try {
      return this.moduleRef.get(IdleTimerTickHandlerContract, { strict: false });
    } catch {
      return null;
    }
  }
}
