import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { AmbientCaptureRepository } from '../../domain/repositories/ambient-capture.repository';
import { AmbientSettingsService } from './ambient-settings.service';

const SWEEP_INTERVAL_MS = 60 * 60 * 1_000;

@Injectable()
export class AmbientRetentionService implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly repository: AmbientCaptureRepository,
    private readonly settings: AmbientSettingsService,
  ) {}

  onModuleInit(): void {
    const initial = setTimeout(() => {
      void this.runSweep().catch(() => undefined);
    }, 15_000);
    initial.unref?.();

    this.timer = setInterval(() => {
      void this.runSweep().catch(() => undefined);
    }, SWEEP_INTERVAL_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runSweep(): Promise<{ prunedDictations: number; prunedCaptureVideos: number }> {
    const config = await this.settings.getConfig();
    const dictationCutoff = new Date(Date.now() - config.dictationRetentionDays * 24 * 60 * 60 * 1_000);
    const prunedDictations = await this.repository.deleteExpiredDictations(dictationCutoff);

    const captureCutoff = new Date(Date.now() - config.captureVideoRetentionDays * 24 * 60 * 60 * 1_000);
    const expiredCaptures = await this.repository.findExpiredCaptures(captureCutoff);
    let prunedCaptureVideos = 0;

    for (const capture of expiredCaptures) {
      await rm(join(capture.bundlePath, 'recording.webm'), { force: true }).catch(() => undefined);
      await rm(join(capture.bundlePath, 'recording.mp4'), { force: true }).catch(() => undefined);
      await rm(join(capture.bundlePath, 'audio.wav'), { force: true }).catch(() => undefined);
      await this.repository.saveCapture({ ...capture, hasVideo: false, hasAudio: false });
      prunedCaptureVideos += 1;
    }

    return { prunedDictations, prunedCaptureVideos };
  }
}
