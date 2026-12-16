import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { IdleTimerRegistryContract } from '../contracts/idle-timer-registry.contract';
import { type IdleTimerTickEvent, IdleTimerTickHandlerContract } from '../contracts/idle-timer-tick-handler.contract';
import { parseDuration } from '../helpers/parse-duration.helper';

const MAX_SETTIMEOUT_MS = 2_147_483_647;

type TimerEntry = {
  timer: ReturnType<typeof setTimeout>;
  durationMs: number;
  duration: string;
  projectId: string | null;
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

  register(subscriberId: string, duration: string, projectId?: string | null): void {
    if (this.entries.has(subscriberId)) {
      this.logger.warn({ subscriberId }, 'Idle timer already registered, skipping');
      return;
    }

    const durationMs = parseDuration(duration);
    if (!durationMs) {
      this.logger.error({ subscriberId, duration }, 'Invalid idle duration, skipping registration');
      return;
    }

    this.startTimer(subscriberId, duration, durationMs, projectId ?? null);
  }

  update(subscriberId: string, duration: string, projectId?: string | null): void {
    const previousProjectId = this.entries.get(subscriberId)?.projectId ?? null;
    this.unregister(subscriberId);

    const durationMs = parseDuration(duration);
    if (!durationMs) {
      this.logger.error({ subscriberId, duration }, 'Invalid idle duration, skipping update');
      return;
    }

    this.startTimer(subscriberId, duration, durationMs, projectId !== undefined ? projectId : previousProjectId);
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
      entry.timer = this.scheduleChunked(subscriberId, entry.durationMs);
    }
  }

  override resetForProject(projectId: string): void {
    for (const [subscriberId, entry] of this.entries) {
      if (entry.projectId && entry.projectId !== projectId) continue;
      clearTimeout(entry.timer);
      entry.timer = this.scheduleChunked(subscriberId, entry.durationMs);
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

  private startTimer(subscriberId: string, duration: string, durationMs: number, projectId: string | null): void {
    const timer = this.scheduleChunked(subscriberId, durationMs);
    this.entries.set(subscriberId, { timer, durationMs, duration, projectId });
    this.logger.info({ subscriberId, duration, durationMs, projectId }, 'Idle timer registered');
  }

  private scheduleChunked(subscriberId: string, remainingMs: number): ReturnType<typeof setTimeout> {
    if (remainingMs <= MAX_SETTIMEOUT_MS) {
      return setTimeout(() => this.onExpired(subscriberId), remainingMs);
    }
    return setTimeout(() => {
      const entry = this.entries.get(subscriberId);
      if (!entry) return;
      entry.timer = this.scheduleChunked(subscriberId, remainingMs - MAX_SETTIMEOUT_MS);
    }, MAX_SETTIMEOUT_MS);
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
