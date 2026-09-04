import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
import { BadRequestException, Injectable } from '@nestjs/common';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { type VideoIR, VideoIRSchema } from '@/server/shared/schemas/video-editing.schema';

const execFileAsync = promisify(execFile);

export type RenderProfile = 'preview' | 'final';

export type RenderVideoOptions = {
  outputPath: string;
  profile?: RenderProfile;
};

export type RenderVideoResult = {
  outputPath: string;
  profile: RenderProfile;
  durationSeconds: number;
  command: string;
};

@Injectable()
export class VideoRendererService {
  constructor(private readonly fileValidator: FileValidationService) {}

  async render(videoIrInput: VideoIR, options: RenderVideoOptions): Promise<RenderVideoResult> {
    const videoIr = VideoIRSchema.parse(videoIrInput);
    const outputPath = await this.fileValidator.validateWritablePath(options.outputPath);
    await mkdir(dirname(outputPath), { recursive: true });

    const profile = options.profile ?? 'preview';
    const sourcePath = await this.fileValidator.validatePath(videoIr.sourcePath);
    const filterScript = await this.buildFilterScript(videoIr);

    const videoBitrate = profile === 'final' ? '6M' : '2M';
    const preset = profile === 'final' ? 'medium' : 'veryfast';

    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-i',
      sourcePath,
      '-filter_complex',
      filterScript,
      '-map',
      '[vout]',
      '-map',
      '[aout]',
      '-c:v',
      'libx264',
      '-preset',
      preset,
      '-b:v',
      videoBitrate,
      '-c:a',
      'aac',
      '-b:a',
      profile === 'final' ? '192k' : '128k',
      '-movflags',
      '+faststart',
      outputPath,
    ];

    const command = `ffmpeg ${args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(' ')}`;
    await execFileAsync('ffmpeg', args, { timeout: profile === 'final' ? 20 * 60_000 : 10 * 60_000 });

    return {
      outputPath,
      profile,
      durationSeconds: videoIr.composition.durationSeconds,
      command,
    };
  }

  private async buildFilterScript(videoIr: VideoIR): Promise<string> {
    if (videoIr.clips.length === 0) {
      throw new BadRequestException('VideoIR must contain at least one clip.');
    }

    const trimParts: string[] = [];
    const concatInputs: string[] = [];

    for (const [index, clip] of videoIr.clips.entries()) {
      const label = `c${index}`;
      trimParts.push(
        `[0:v]trim=start=${clip.sourceRange.start}:end=${clip.sourceRange.end},setpts=PTS-STARTPTS,${this.scaleFilter(videoIr)}[${label}v]`,
      );
      trimParts.push(`[0:a]atrim=start=${clip.sourceRange.start}:end=${clip.sourceRange.end},asetpts=PTS-STARTPTS[${label}a]`);
      concatInputs.push(`[${label}v][${label}a]`);
    }

    const audioFilters = videoIr.audioOperations
      .map((operation) => operation.ffmpegFilter)
      .filter((filter): filter is string => Boolean(filter))
      .join(',');

    const concatLine = `${concatInputs.join('')}concat=n=${videoIr.clips.length}:v=1:a=1[vcat][acat]`;
    const audioLine = audioFilters.length > 0 ? `[acat]${audioFilters}[aout]` : '[acat]anull[aout]';

    const videoChain = await this.buildVideoChain(videoIr);
    const videoOut = this.composeVideoOutput(videoChain);

    return [...trimParts, concatLine, audioLine, videoOut].join(';');
  }

  private composeVideoOutput(chain: string): string {
    if (chain.includes('[vout]')) return chain;
    const labelMatch = chain.match(/\[([^\]]+)\]$/);
    const label = labelMatch?.[1] ?? 'vcat';
    if (chain === `[${label}]`) return `[${label}]null[vout]`;
    return `${chain};[${label}]null[vout]`;
  }

  private async buildVideoChain(videoIr: VideoIR): Promise<string> {
    let label = 'vcat';
    const segments: string[] = [];

    for (const [index, transform] of videoIr.transforms.entries()) {
      if (transform.type !== 'scale' || typeof transform.value !== 'number') continue;
      const nextLabel = `zt${index}`;
      const scale = transform.value;
      segments.push(
        `[${label}]scale=iw*${scale}:ih*${scale}:eval=frame:enable='between(t,${transform.start},${transform.end})',crop=iw/${scale}:ih/${scale}:eval=frame:enable='between(t,${transform.start},${transform.end})'[${nextLabel}]`,
      );
      label = nextLabel;
    }

    for (const [index, overlay] of videoIr.overlays.entries()) {
      const assetPath = await this.fileValidator.validatePath(overlay.assetPath);
      const escapedPath = assetPath.replace(/'/g, "'\\''");
      const nextLabel = `ov${index}`;
      segments.push(
        `movie='${escapedPath}',scale=iw*0.55:-1[${nextLabel}img];[${label}][${nextLabel}img]overlay=x=(W-w)/2:y=(H-h)/2:enable='between(t,${overlay.start},${overlay.end})'[${nextLabel}]`,
      );
      label = nextLabel;
    }

    const captionFilter = this.buildCaptionFilter(videoIr.captions, label);
    if (captionFilter) {
      segments.push(captionFilter);
      return segments.join(';');
    }

    if (label === 'vcat') {
      return '[vcat]';
    }

    segments.push(`[${label}]null[vout]`);
    return segments.join(';');
  }

  private scaleFilter(videoIr: VideoIR): string {
    return `scale=${videoIr.composition.width}:${videoIr.composition.height}:force_original_aspect_ratio=decrease,pad=${videoIr.composition.width}:${videoIr.composition.height}:(ow-iw)/2:(oh-ih)/2`;
  }

  private buildCaptionFilter(captions: VideoIR['captions'], inputLabel: string): string | null {
    if (captions.length === 0) return null;

    const drawtextChain = captions
      .map((caption) => {
        const escaped = caption.text.replace(/[:\\']/g, '\\$&');
        return `drawtext=text='${escaped}':enable='between(t,${caption.start},${caption.end})':x=(w-text_w)/2:y=h-80:fontsize=28:fontcolor=white:borderw=2:bordercolor=black`;
      })
      .join(',');

    return `[${inputLabel}]${drawtextChain}[vout]`;
  }
}
