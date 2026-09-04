import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type { TimeRange } from '@/server/shared/schemas/video-editing.schema';

const execFileAsync = promisify(execFile);

export type DetectSilenceOptions = {
  path: string;
  noiseDb?: number;
  minDurationSeconds?: number;
};

export type DetectSilenceResult = {
  sourcePath: string;
  silences: TimeRange[];
  noiseDb: number;
  minDurationSeconds: number;
};

@Injectable()
export class SilenceDetectionService {
  constructor(private readonly fileValidator: FileValidationService) {}

  async detect(options: DetectSilenceOptions): Promise<DetectSilenceResult> {
    const sourcePath = await this.fileValidator.validatePath(options.path);
    const noiseDb = options.noiseDb ?? -30;
    const minDurationSeconds = options.minDurationSeconds ?? 0.35;

    const args = [
      '-hide_banner',
      '-loglevel',
      'info',
      '-i',
      sourcePath,
      '-af',
      `silencedetect=noise=${noiseDb}dB:d=${minDurationSeconds}`,
      '-f',
      'null',
      '-',
    ];

    const { stderr } = await execFileAsync('ffmpeg', args, { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 });
    const silences = this.parseSilencedetect(stderr);

    return {
      sourcePath,
      silences,
      noiseDb,
      minDurationSeconds,
    };
  }

  private parseSilencedetect(log: string): TimeRange[] {
    const starts: number[] = [];
    const ends: number[] = [];

    for (const line of log.split('\n')) {
      const startMatch = line.match(/silence_start:\s*([0-9.]+)/);
      if (startMatch) starts.push(Number.parseFloat(startMatch[1]));

      const endMatch = line.match(/silence_end:\s*([0-9.]+)/);
      if (endMatch) ends.push(Number.parseFloat(endMatch[1]));
    }

    const silences: TimeRange[] = [];
    for (let index = 0; index < starts.length; index += 1) {
      const start = starts[index];
      const end = ends[index] ?? starts[index];
      if (end > start) silences.push({ start, end });
    }

    return silences;
  }
}
