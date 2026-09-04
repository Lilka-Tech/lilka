import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { VideoCompilerService } from '@/server/lilka/video-editing/domain/services/video-compiler.service';
import { VideoRendererService } from '@/server/lilka/video-editing/domain/services/video-renderer.service';
import { TimelineMapperService } from '@/server/lilka/video-editing/domain/services/timeline-mapper.service';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { buildTalkingHeadFixture } from '../../../../fixtures/video-editing.fixture';

const execFileAsync = promisify(execFile);
const WORK_DIR = join(import.meta.dir, '.video-editing-pipeline-workdir');

async function ffmpegAvailable(): Promise<boolean> {
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
}

async function createSyntheticTalkingHead(path: string, durationSeconds = 6): Promise<void> {
  await mkdir(join(path, '..'), { recursive: true });
  await execFileAsync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `testsrc=duration=${durationSeconds}:size=1280x720:rate=30`,
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=440:duration=${durationSeconds}`,
    '-shortest',
    '-pix_fmt',
    'yuv420p',
    path,
  ]);
}

describe('video-editing pipeline (ffmpeg)', () => {
  let hasFfmpeg = false;
  const rawPath = join(WORK_DIR, 'raw.mp4');
  const overlayPath = join(WORK_DIR, 'overlay.png');
  const previewPath = join(WORK_DIR, 'preview.mp4');

  beforeAll(async () => {
    hasFfmpeg = await ffmpegAvailable();
    if (!hasFfmpeg) return;

    await mkdir(WORK_DIR, { recursive: true });
    await createSyntheticTalkingHead(rawPath, 6);
    await execFileAsync('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=blue:s=320x180',
      '-frames:v',
      '1',
      overlayPath,
    ]);
  });

  afterAll(async () => {
    if (!hasFfmpeg) return;
    await execFileAsync('rm', ['-rf', WORK_DIR]);
  });

  it('compiles and renders a preview mp4 from structured artifacts', async () => {
    if (!hasFfmpeg) {
      expect(true).toBe(true);
      return;
    }

    const fixture = buildTalkingHeadFixture(rawPath, 6);
    fixture.visualPlan.items[0].asset.path = overlayPath;

    const compiler = new VideoCompilerService(new TimelineMapperService());
    const logger = { debug: () => {}, error: () => {}, info: () => {}, warn: () => {} } as never;
    const renderer = new VideoRendererService(new FileValidationService(logger));

    const videoIr = compiler.compile({
      materialAnalysis: fixture.materialAnalysis,
      editDecisions: fixture.editDecisions,
      visualPlan: fixture.visualPlan,
      audioPlan: fixture.audioPlan,
    });

    const result = await renderer.render(videoIr, { outputPath: previewPath, profile: 'preview' });

    expect(result.outputPath).toBe(previewPath);
    expect(result.durationSeconds).toBeGreaterThan(0);

    const probe = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      previewPath,
    ]);

    const renderedDuration = Number.parseFloat(probe.stdout.trim());
    expect(renderedDuration).toBeGreaterThan(0.5);
  });
});
