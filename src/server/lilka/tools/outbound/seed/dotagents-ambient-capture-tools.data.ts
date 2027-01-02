import type { NativeDotAgentsToolSeedSpec } from './dotagents-decisions-tools.data';

const COMMON_LILKA_DIR_HELPER = `
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

function resolveLilkaDataDir(): string {
  const explicit = process.env.LILKA_DATA_DIR?.trim();
  if (explicit) return resolve(explicit);
  return join(homedir(), '.config', 'lilkatech', 'lilka');
}

function normalizeSearch(value: string): string {
  return value.normalize('NFD').replace(/\\p{Diacritic}/gu, '').toLowerCase();
}
`;

export const AMBIENT_CAPTURE_TOOL_SPECS: readonly NativeDotAgentsToolSeedSpec[] = [
  {
    slug: 'list_meetings',
    packSlug: 'ambient-capture',
    description: 'List recorded meetings for the active Lilka project, including title, duration, isolated audio scope, and bundle paths.',
    tags: ['meetings', 'recordings', 'transcript', 'ambient-capture'],
    readOnly: true,
    timeoutMs: 30_000,
    source: `${COMMON_LILKA_DIR_HELPER}
import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'list_meetings',
  description: 'List recorded meetings for the active Lilka project, including title, duration, isolated audio scope, and bundle paths.',
  pack: 'ambient-capture',
  tags: ['meetings', 'recordings', 'transcript', 'ambient-capture'],
  readOnly: true,
  input: z.object({
    limit: z.number().int().min(1).max(100).default(20),
    dateFrom: z.string().optional().describe('Optional ISO date lower bound (YYYY-MM-DD).'),
    dateTo: z.string().optional().describe('Optional ISO date upper bound (YYYY-MM-DD).'),
  }),
  async execute(input, ctx) {
    const projectId = ctx.workspace.projectId;
    if (!projectId) {
      return { error: 'list_meetings requires an active project scope (workspace.projectId).', meetings: [] };
    }
    const dir = join(resolveLilkaDataDir(), 'recordings', projectId);
    if (!existsSync(dir)) return { projectId, meetings: [] };
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    const meetings: Array<Record<string, unknown>> = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.endsWith('.meeting')) continue;
      const bundleDir = join(dir, entry.name);
      const raw = await readFile(join(bundleDir, 'meeting.json'), 'utf8').catch(() => null);
      if (!raw) continue;
      try {
        const meta = JSON.parse(raw) as Record<string, unknown>;
        const createdAt = String(meta.createdAt ?? '');
        if (input.dateFrom && createdAt && createdAt < input.dateFrom) continue;
        if (input.dateTo && createdAt && createdAt.slice(0, 10) > input.dateTo) continue;
        meetings.push({
          id: meta.recordingId ?? entry.name.replace(/\\.meeting$/, ''),
          title: meta.title ?? entry.name,
          createdAt,
          durationMs: meta.durationMs ?? 0,
          scope: meta.scope ?? null,
          turnsCount: meta.turnsCount ?? 0,
          bundleDir,
        });
      } catch {
        // Ignore malformed meeting manifest.
      }
    }
    meetings.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return { projectId, count: meetings.length, meetings: meetings.slice(0, input.limit) };
  },
});
`,
  },
  {
    slug: 'search_meeting_transcripts',
    packSlug: 'ambient-capture',
    description:
      'Search meeting transcripts and notes inside the active project with accent-insensitive lexical ranking (and semantic boost when embeddings are configured).',
    tags: ['meetings', 'search', 'transcript', 'ambient-capture'],
    readOnly: true,
    timeoutMs: 45_000,
    source: `${COMMON_LILKA_DIR_HELPER}
import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'search_meeting_transcripts',
  description: 'Search meeting transcripts and notes inside the active project with accent-insensitive lexical ranking.',
  pack: 'ambient-capture',
  tags: ['meetings', 'search', 'transcript', 'ambient-capture'],
  readOnly: true,
  input: z.object({
    query: z.string().min(1).describe('Search query terms or natural question.'),
    limit: z.number().int().min(1).max(30).default(10),
  }),
  async execute(input, ctx) {
    const projectId = ctx.workspace.projectId;
    if (!projectId) {
      return { error: 'search_meeting_transcripts requires an active project scope.', hits: [] };
    }
    const dir = join(resolveLilkaDataDir(), 'recordings', projectId);
    if (!existsSync(dir)) return { projectId, hits: [] };
    const tokens = normalizeSearch(input.query).split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
    if (tokens.length === 0) return { projectId, hits: [] };
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    const hits: Array<{ id: string; title: string; score: number; snippet: string; createdAt: string; bundleDir: string }> = [];

    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.endsWith('.meeting')) continue;
      const bundleDir = join(dir, entry.name);
      const [metaRaw, transcript, notes] = await Promise.all([
        readFile(join(bundleDir, 'meeting.json'), 'utf8').catch(() => '{}'),
        readFile(join(bundleDir, 'transcript.md'), 'utf8').catch(() => ''),
        readFile(join(bundleDir, 'notes.md'), 'utf8').catch(() => ''),
      ]);
      const meta = JSON.parse(metaRaw) as { recordingId?: string; title?: string; createdAt?: string };
      const haystack = \`\${meta.title ?? ''}\\n\${notes}\\n\${transcript}\`;
      const norm = normalizeSearch(haystack);
      let matched = 0;
      let firstIdx = -1;
      for (const token of tokens) {
        const idx = norm.indexOf(token);
        if (idx !== -1) {
          matched += 1;
          if (firstIdx === -1 || idx < firstIdx) firstIdx = idx;
        }
      }
      if (matched === 0) continue;
      const start = Math.max(0, firstIdx - 90);
      hits.push({
        id: meta.recordingId ?? entry.name.replace(/\\.meeting$/, ''),
        title: meta.title ?? entry.name,
        score: matched / tokens.length,
        snippet: haystack.slice(start, start + 260).replace(/\\s+/g, ' ').trim(),
        createdAt: meta.createdAt ?? '',
        bundleDir,
      });
    }
    hits.sort((a, b) => b.score - a.score || b.createdAt.localeCompare(a.createdAt));
    return { projectId, query: input.query, hits: hits.slice(0, input.limit) };
  },
});
`,
  },
  {
    slug: 'get_meeting_transcript',
    packSlug: 'ambient-capture',
    description: 'Read the speaker-attributed transcript Markdown (Você / Outros with timestamps) of a project meeting.',
    tags: ['meetings', 'transcript', 'ambient-capture'],
    readOnly: true,
    timeoutMs: 30_000,
    source: `${COMMON_LILKA_DIR_HELPER}
import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'get_meeting_transcript',
  description: 'Read the speaker-attributed transcript Markdown of a project meeting.',
  pack: 'ambient-capture',
  tags: ['meetings', 'transcript', 'ambient-capture'],
  readOnly: true,
  input: z.object({
    meetingId: z.string().regex(/^[0-9a-f-]{8,64}$/i).describe('Recording / meeting UUID from list_meetings.'),
  }),
  async execute(input, ctx) {
    const projectId = ctx.workspace.projectId;
    if (!projectId) return { error: 'get_meeting_transcript requires an active project scope.' };
    const bundleDir = join(resolveLilkaDataDir(), 'recordings', projectId, \`\${input.meetingId}.meeting\`);
    const transcript = await readFile(join(bundleDir, 'transcript.md'), 'utf8').catch(() => null);
    if (transcript === null) return { error: \`Meeting transcript not found for \${input.meetingId} in project \${projectId}.\` };
    return { meetingId: input.meetingId, projectId, bundleDir, transcript };
  },
});
`,
  },
  {
    slug: 'get_meeting_notes',
    packSlug: 'ambient-capture',
    description: 'Read the structured Markdown notes (summary, decisions, next steps, chapters) of a project meeting.',
    tags: ['meetings', 'notes', 'summary', 'ambient-capture'],
    readOnly: true,
    timeoutMs: 30_000,
    source: `${COMMON_LILKA_DIR_HELPER}
import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'get_meeting_notes',
  description: 'Read the structured Markdown notes of a project meeting.',
  pack: 'ambient-capture',
  tags: ['meetings', 'notes', 'summary', 'ambient-capture'],
  readOnly: true,
  input: z.object({
    meetingId: z.string().regex(/^[0-9a-f-]{8,64}$/i).describe('Recording / meeting UUID from list_meetings.'),
  }),
  async execute(input, ctx) {
    const projectId = ctx.workspace.projectId;
    if (!projectId) return { error: 'get_meeting_notes requires an active project scope.' };
    const bundleDir = join(resolveLilkaDataDir(), 'recordings', projectId, \`\${input.meetingId}.meeting\`);
    const notes = await readFile(join(bundleDir, 'notes.md'), 'utf8').catch(() => null);
    if (notes === null) return { error: \`Meeting notes not found for \${input.meetingId} in project \${projectId}.\` };
    return { meetingId: input.meetingId, projectId, bundleDir, notes };
  },
});
`,
  },
  {
    slug: 'inspect_capture',
    packSlug: 'ambient-capture',
    description: 'Inspect a saved annotated screen capture bundle returning summary, transcript, automatic image/video analyses, keyframes, and file paths.',
    tags: ['capture', 'annotate', 'screenshot', 'vision', 'ambient-capture'],
    readOnly: true,
    timeoutMs: 30_000,
    source: `${COMMON_LILKA_DIR_HELPER}
import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'inspect_capture',
  description: 'Inspect a saved annotated screen capture bundle returning summary, transcript, automatic image/video analyses, keyframes, and file paths.',
  pack: 'ambient-capture',
  tags: ['capture', 'annotate', 'screenshot', 'vision', 'ambient-capture'],
  readOnly: true,
  input: z.object({
    bundlePath: z.string().optional().describe('Absolute path to a saved capture folder. Defaults to the most recent capture.'),
  }),
  async execute(input) {
    const capturesRoot = resolve(join(resolveLilkaDataDir(), 'ambient', 'captures'));
    let targetDir: string | null = null;
    if (input.bundlePath) {
      const candidate = resolve(input.bundlePath);
      if (!candidate.startsWith(\`\${capturesRoot}/\`) || !existsSync(candidate)) {
        return { error: 'Capture bundle path must reside inside the Lilka ambient captures directory.' };
      }
      targetDir = candidate;
    } else if (existsSync(capturesRoot)) {
      const entries = (await readdir(capturesRoot, { withFileTypes: true }).catch(() => []))
        .filter((e) => e.isDirectory() && existsSync(join(capturesRoot, e.name, 'annotation.json')))
        .map((e) => e.name)
        .sort()
        .reverse();
      if (entries[0]) targetDir = join(capturesRoot, entries[0]);
    }
    if (!targetDir) return { error: 'No annotated screen capture bundle found.' };

    const [annotationRaw, summary, transcript, imageAnalysis, videoAnalysis] = await Promise.all([
      readFile(join(targetDir, 'annotation.json'), 'utf8').catch(() => null),
      readFile(join(targetDir, 'summary.md'), 'utf8').catch(() => ''),
      readFile(join(targetDir, 'transcript.md'), 'utf8').catch(() => ''),
      readFile(join(targetDir, 'image-analysis.md'), 'utf8').catch(() => null),
      readFile(join(targetDir, 'video-analysis.md'), 'utf8').catch(() => null),
    ]);
    const mp4Path = join(targetDir, 'recording.mp4');
    const webmPath = join(targetDir, 'recording.webm');
    const audioPath = join(targetDir, 'audio.wav');
    return {
      bundlePath: targetDir,
      annotation: annotationRaw ? JSON.parse(annotationRaw) : null,
      summary,
      transcript,
      imageAnalysis,
      videoAnalysis,
      contactSheetPath: existsSync(join(targetDir, 'contact-sheet.png')) ? join(targetDir, 'contact-sheet.png') : null,
      audioPath: existsSync(audioPath) ? audioPath : null,
      videoPath: existsSync(mp4Path) ? mp4Path : existsSync(webmPath) ? webmPath : null,
    };
  },
});
`,
  },
  {
    slug: 'zoom_capture_frames',
    packSlug: 'ambient-capture',
    description: 'Extract dense PNG frames for a specific time range [startSec, endSec] from an annotated screen capture bundle video into <bundle>/zoom/.',
    tags: ['capture', 'annotate', 'video', 'frames', 'ambient-capture'],
    readOnly: true,
    timeoutMs: 60_000,
    source: `${COMMON_LILKA_DIR_HELPER}
import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { promisify } from 'node:util';
import { defineTool, z } from '@dotagents/sdk';

const execFileAsync = promisify(execFile);

export default defineTool({
  name: 'zoom_capture_frames',
  description: 'Extract dense PNG frames for a specific time range [startSec, endSec] from an annotated screen capture bundle video.',
  pack: 'ambient-capture',
  tags: ['capture', 'annotate', 'video', 'frames', 'ambient-capture'],
  readOnly: true,
  timeoutMs: 60_000,
  input: z.object({
    bundlePath: z.string().min(1).describe('Absolute path to the capture folder.'),
    startSec: z.number().min(0),
    endSec: z.number().min(0.5),
    fps: z.number().min(0.2).max(4).default(1),
    maxFrames: z.number().int().min(1).max(20).default(10),
  }),
  async execute(input) {
    const capturesRoot = resolve(join(resolveLilkaDataDir(), 'ambient', 'captures'));
    const targetDir = resolve(input.bundlePath);
    if (!targetDir.startsWith(\`\${capturesRoot}/\`) || !existsSync(targetDir)) {
      return { error: 'bundlePath must reside inside the Lilka ambient captures directory.' };
    }
    const mp4File = join(targetDir, 'recording.mp4');
    const webmFile = join(targetDir, 'recording.webm');
    const videoFile = existsSync(mp4File) ? mp4File : webmFile;
    if (!existsSync(videoFile)) return { error: 'recording video not found in capture bundle.' };
    const endSec = Math.max(input.startSec + 0.5, input.endSec);
    const zoomDir = join(targetDir, 'zoom', \`\${Math.round(input.startSec * 1000)}-\${Math.round(endSec * 1000)}\`);
    await mkdir(zoomDir, { recursive: true, mode: 0o700 });
    await execFileAsync(
      'ffmpeg',
      ['-y', '-ss', String(input.startSec), '-to', String(endSec), '-i', videoFile, '-vf', \`fps=\${input.fps}\`, '-frames:v', String(input.maxFrames), join(zoomDir, 'frame-%02d.png')],
      { timeout: 50_000 },
    );
    const files: string[] = [];
    for (let i = 1; i <= input.maxFrames; i += 1) {
      const candidate = join(zoomDir, \`frame-\${String(i).padStart(2, '0')}.png\`);
      if (existsSync(candidate)) files.push(candidate);
    }
    return { bundlePath: targetDir, zoomDir, count: files.length, files };
  },
});
`,
  },
];
