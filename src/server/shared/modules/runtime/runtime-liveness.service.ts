import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { resolveLilkaDataDirectory } from '../../helpers/lilka-data-directory';

export type RuntimeLivenessSnapshot = {
  activeGenerations: number;
  eventLoopLagMs: number;
};

export type RuntimeHeartbeatFile = {
  activeGenerations: number;
  updatedAt: number;
};

export function resolveRuntimeHeartbeatPath(): string {
  if (process.env.LILKA_RUNTIME_HEARTBEAT_FILE?.trim()) return process.env.LILKA_RUNTIME_HEARTBEAT_FILE.trim();
  const databasePath = process.env.LILKA_DATABASE_PATH;
  if (databasePath) return join(dirname(databasePath), 'runtime-heartbeat.json');
  return join(resolveLilkaDataDirectory(), 'runtime-heartbeat.json');
}

@Injectable()
export class RuntimeLivenessService implements OnModuleDestroy {
  private activeGenerations = 0;
  private lastPulseAt = Date.now();
  private readonly pulseTimer: ReturnType<typeof setInterval>;
  private generationHeartbeatTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.pulseTimer = setInterval(() => {
      this.lastPulseAt = Date.now();
    }, 500);
    this.pulseTimer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.pulseTimer);
    if (this.generationHeartbeatTimer) clearInterval(this.generationHeartbeatTimer);
    this.clearHeartbeat();
  }

  acquireGeneration(): void {
    this.activeGenerations += 1;
    this.persistHeartbeat();
    this.ensureGenerationHeartbeatTimer();
  }

  releaseGeneration(): void {
    this.activeGenerations = Math.max(0, this.activeGenerations - 1);
    this.persistHeartbeat();
    if (this.activeGenerations === 0) {
      if (this.generationHeartbeatTimer) {
        clearInterval(this.generationHeartbeatTimer);
        this.generationHeartbeatTimer = null;
      }
      this.clearHeartbeat();
    }
  }

  snapshot(): RuntimeLivenessSnapshot {
    return {
      activeGenerations: this.activeGenerations,
      eventLoopLagMs: Math.max(0, Date.now() - this.lastPulseAt),
    };
  }

  private ensureGenerationHeartbeatTimer(): void {
    if (this.generationHeartbeatTimer) return;
    this.generationHeartbeatTimer = setInterval(() => {
      if (this.activeGenerations > 0) this.persistHeartbeat();
    }, 2_000);
    this.generationHeartbeatTimer.unref();
  }

  private persistHeartbeat(): void {
    if (this.activeGenerations <= 0) return;
    const path = resolveRuntimeHeartbeatPath();
    mkdirSync(dirname(path), { recursive: true });
    const payload: RuntimeHeartbeatFile = {
      activeGenerations: this.activeGenerations,
      updatedAt: Date.now(),
    };
    writeFileSync(path, JSON.stringify(payload), 'utf8');
  }

  private clearHeartbeat(): void {
    const path = resolveRuntimeHeartbeatPath();
    if (!existsSync(path)) return;
    try {
      unlinkSync(path);
    } catch {
      /* best effort */
    }
  }
}
