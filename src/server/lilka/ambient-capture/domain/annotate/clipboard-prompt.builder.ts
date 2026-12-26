import { join } from 'node:path';
import { sanitizeExternalLabel } from '../meetings/meeting-catalog';

export interface AnnotatedMarkSummary {
  id: string;
  t0: number;
  t1: number;
  boxNorm: [number, number, number, number];
  shape: string;
  description: string;
}

export interface AnnotatedKeyframeSummary {
  index: number;
  tMs: number;
  reason: string;
  file: string;
  cleanFile: string;
  cropFile?: string | null;
  markIds: string[];
  event: string;
  said?: string;
}

export interface CaptureSummaryInput {
  id: string;
  title: string;
  bundlePath: string;
  createdAtIso: string;
  durationMs: number;
  appName?: string | null;
  windowTitle?: string | null;
  transcriptText: string;
  keyframes: readonly AnnotatedKeyframeSummary[];
  marks?: readonly AnnotatedMarkSummary[];
  hasContactSheet: boolean;
  hasVideo: boolean;
  videoFilename?: string;
  hasAudio: boolean;
  imageAnalysis?: string | null;
  videoAnalysis?: string | null;
  customTemplate?: string | null;
}

const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳'];

function circledBadge(n: number): string {
  return CIRCLED_NUMS[n - 1] ?? `(${n})`;
}

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatMarkLine(mark: AnnotatedMarkSummary, badgeNumber: number): string {
  const badge = circledBadge(badgeNumber);
  const [x0, y0, x1, y1] = mark.boxNorm;
  const f = (n: number) => Math.max(0, Math.min(1, n)).toFixed(2);
  if (mark.shape === 'circle') return `  ${badge} circled region x ${f(x0)}–${f(x1)}, y ${f(y0)}–${f(y1)}`;
  if (mark.shape === 'underline') return `  ${badge} underlined x ${f(x0)}–${f(x1)} at y ${f((y0 + y1) / 2)}`;
  if (mark.shape === 'line') return `  ${badge} marked line x ${f(x0)}–${f(x1)}, y ${f(y0)}–${f(y1)}`;
  return `  ${badge} ${mark.description || `${mark.shape} at x ${f(x0)}–${f(x1)}, y ${f(y0)}–${f(y1)}`}`;
}

export function alignWordsToKeyframes(
  keyframes: readonly Omit<AnnotatedKeyframeSummary, 'said'>[],
  words: readonly { start: number; end: number; text: string }[],
): AnnotatedKeyframeSummary[] {
  if (keyframes.length === 0) return [];
  if (words.length === 0) return keyframes.map((kf) => ({ ...kf }));

  const boundaries = keyframes.map((kf, idx) => {
    const prev = keyframes[idx - 1];
    const next = keyframes[idx + 1];
    const prevT = !prev ? 0 : Math.floor((prev.tMs + kf.tMs) / 2);
    const nextT = !next ? Number.MAX_SAFE_INTEGER : Math.floor((kf.tMs + next.tMs) / 2);
    return { startMs: prevT, endMs: nextT };
  });

  return keyframes.map((kf, idx) => {
    const win = boundaries[idx];
    if (!win) return { ...kf };
    const slice = words
      .filter((w) => {
        const wMs = Math.round(w.start * 1000);
        return wMs >= win.startMs && wMs < win.endMs;
      })
      .map((w) => w.text)
      .join(' ')
      .trim();
    return { ...kf, ...(slice ? { said: slice } : {}) };
  });
}

export function buildCaptureSummaryMarkdown(input: CaptureSummaryInput): string {
  const safeTitle = sanitizeExternalLabel(input.title, 'Captura anotada', 120);
  const safeApp = input.appName ? sanitizeExternalLabel(input.appName, 'macOS', 80) : null;
  const seconds = Math.max(1, Math.round(input.durationMs / 1000));

  const lines: string[] = [
    `# ${safeTitle}`,
    '',
    `- **Data:** ${input.createdAtIso}`,
    `- **Duração:** ${seconds}s`,
    ...(safeApp ? [`- **App:** ${safeApp}`] : []),
    `- **Pasta do bundle:** \`${input.bundlePath}\``,
    '',
    '## Momentos e Marcas (Keyframes)',
    '',
  ];

  if (input.keyframes.length === 0) {
    lines.push('_Nenhum keyframe extraído._');
  } else {
    for (const kf of input.keyframes) {
      const markTag = kf.markIds.length > 0 ? `✎ ${kf.event}` : `[${kf.event}]`;
      const saidPart = kf.said ? ` — "${kf.said}"` : '';
      lines.push(`- **#${kf.index} (${formatClock(kf.tMs)})** ${markTag}${saidPart} (\`${kf.file}\`)`);
    }
  }

  lines.push('', '## Transcrição', '', input.transcriptText.trim() || '_Sem fala transcrita._');

  if (input.imageAnalysis?.trim()) {
    lines.push('', '## Análise Visual Automática (imageInput)', '', input.imageAnalysis.trim());
  }
  if (input.videoAnalysis?.trim()) {
    lines.push('', '## Análise de Vídeo Automática (videoInput)', '', input.videoAnalysis.trim());
  }

  return `${lines.join('\n')}\n`;
}

function applyCustomTemplate(template: string, input: CaptureSummaryInput): string {
  return template
    .replaceAll('{{summaryPath}}', join(input.bundlePath, 'summary.md'))
    .replaceAll('{{transcriptPath}}', join(input.bundlePath, 'transcript.md'))
    .replaceAll('{{contactSheetPath}}', join(input.bundlePath, 'contact-sheet.png'))
    .replaceAll('{{framesDir}}', join(input.bundlePath, 'frames'))
    .replaceAll('{{videoPath}}', join(input.bundlePath, input.videoFilename ?? 'recording.mp4'))
    .replaceAll('{{audioPath}}', join(input.bundlePath, 'audio.wav'))
    .replaceAll('{{imageAnalysisPath}}', join(input.bundlePath, 'image-analysis.md'))
    .replaceAll('{{videoAnalysisPath}}', join(input.bundlePath, 'video-analysis.md'))
    .replaceAll('{{bundlePath}}', input.bundlePath)
    .replaceAll('{{transcript}}', input.transcriptText.trim());
}

function buildFileLines(input: CaptureSummaryInput): string[] {
  const lines: string[] = [];
  const prints: string[] = [];
  if (input.hasContactSheet) prints.push('contact-sheet.png');
  for (const kf of input.keyframes.slice(0, 12)) {
    prints.push(kf.file);
    if (kf.cropFile) prints.push(kf.cropFile);
  }
  if (prints.length > 0) lines.push(`- Prints: ${prints.join(', ')}`);
  if (input.hasAudio) lines.push('- Audio: audio.wav');
  if (input.hasVideo) lines.push(`- Video: ${input.videoFilename ?? 'recording.mp4'}`);

  const analyses: string[] = [];
  if (input.imageAnalysis?.trim()) analyses.push('image-analysis.md');
  if (input.videoAnalysis?.trim()) analyses.push('video-analysis.md');
  if (analyses.length > 0) lines.push(`- Analysis: ${analyses.join(', ')}`);
  return lines;
}

function buildKeyframeLines(input: CaptureSummaryInput): string[] {
  const markById = new Map((input.marks ?? []).map((m, idx) => [m.id, { mark: m, badge: idx + 1 }]));
  const lines: string[] = [];
  for (const kf of input.keyframes.slice(0, 12)) {
    const quote = kf.said?.trim() ? ` “${kf.said.trim()}”` : kf.event ? ` ${kf.event}` : '';
    lines.push(`- #${kf.index} (${formatClock(kf.tMs)})${quote}`);
    for (const markId of kf.markIds) {
      const entry = markById.get(markId);
      if (entry) lines.push(formatMarkLine(entry.mark, entry.badge));
    }
  }
  return lines;
}

export function buildClipboardHandoffPrompt(input: CaptureSummaryInput): string {
  if (input.customTemplate?.trim()) return applyCustomTemplate(input.customTemplate, input);

  const lines: string[] = [`Capture folder: ${input.bundlePath}`];
  const fileLines = buildFileLines(input);
  if (fileLines.length > 0) {
    lines.push('Files:', ...fileLines);
  }

  const keyframeLines = buildKeyframeLines(input);
  if (keyframeLines.length > 0) {
    lines.push(...keyframeLines);
  }
  const hasAnyKeyframeSpeech = input.keyframes.some((kf) => Boolean(kf.said?.trim()));
  if (!hasAnyKeyframeSpeech && input.transcriptText.trim()) {
    lines.push(`Transcript: “${input.transcriptText.trim()}”`);
  }

  return lines.join('\n');
}
