import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { CLI_EXIT_CODES, type CliIo } from '../types';

interface MeetingManifestFile {
  recordingId: string;
  projectId?: string | null;
  bundleDir?: string;
  title: string;
  durationMs?: number;
  createdAt?: string;
}

interface DiscoveredMeeting {
  id: string;
  title: string;
  createdAt: string;
  durationMs: number;
  bundleDir: string;
}

function parseClockToSeconds(clock: string): number | null {
  const parts = clock.trim().split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return (parts[0] ?? 0) * 60 + (parts[1] ?? 0);
  if (parts.length === 3) return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0);
  return null;
}

function collectMeetingRoots(cwd: string): string[] {
  const roots = new Set<string>();
  const userRoot = resolveDotAgentsUserRoot();
  roots.add(join(userRoot, 'meetings'));
  roots.add(join(resolve(cwd), '.agents', 'meetings'));

  const registryPath = join(userRoot, 'projects.yaml');
  if (existsSync(registryPath)) {
    try {
      const parsed = parseYaml(readFileSync(registryPath, 'utf8')) as {
        projects?: Array<{ path?: string; localFolderPath?: string; harnessRepositoryPath?: string }>;
      };
      for (const proj of parsed?.projects ?? []) {
        const harness = proj.harnessRepositoryPath?.trim();
        const folder = proj.localFolderPath?.trim() || proj.path?.trim();
        if (harness) roots.add(join(harness, 'meetings'));
        else if (folder) roots.add(join(folder, '.agents', 'meetings'));
      }
    } catch {
      // Ignore malformed projects.yaml.
    }
  }
  return [...roots].filter(existsSync);
}

function readMeetingManifest(bundleDir: string): DiscoveredMeeting | null {
  const manifestPath = join(bundleDir, 'meeting.json');
  if (!existsSync(manifestPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as MeetingManifestFile;
    if (!parsed.recordingId) return null;
    return {
      id: parsed.recordingId,
      title: parsed.title || parsed.recordingId,
      createdAt: parsed.createdAt || '',
      durationMs: parsed.durationMs ?? 0,
      bundleDir,
    };
  } catch {
    return null;
  }
}

function discoverAllMeetings(cwd: string): DiscoveredMeeting[] {
  const byId = new Map<string, DiscoveredMeeting>();
  for (const root of collectMeetingRoots(cwd)) {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const meeting = readMeetingManifest(join(root, entry.name));
      if (meeting && !byId.has(meeting.id)) byId.set(meeting.id, meeting);
    }
  }
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function filterTranscriptByWindow(transcript: string, fromSec: number | null, toSec: number | null): string {
  if (fromSec === null && toSec === null) return transcript;
  const blocks = transcript.split(/\n(?=\*\*[^*]+\*\*\s*·\s*\d{2}:\d{2})/);
  const matched = blocks.filter((block) => {
    const match = block.match(/·\s*(\d{2}:\d{2}(?::\d{2})?)/);
    if (!match?.[1]) return false;
    const sec = parseClockToSeconds(match[1]);
    if (sec === null) return false;
    if (fromSec !== null && sec < fromSec) return false;
    if (toSec !== null && sec > toSec) return false;
    return true;
  });
  return matched.length > 0 ? matched.join('\n').trim() : '_No transcript turns in the requested time range._';
}

function readFlagValue(args: readonly string[], flag: string): string | null {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? (args[idx + 1] ?? null) : null;
}

function formatMeetingsHelp(): string {
  return [
    'Usage:',
    '  lilka meetings list [--json]',
    '  lilka meetings show <id|latest> [--md] [--from <mm:ss>] [--to <mm:ss>]',
    '  lilka meetings search [--meeting <id>] "<query>"',
    '',
  ].join('\n');
}

function runList(meetings: readonly DiscoveredMeeting[], args: readonly string[], io: CliIo): number {
  if (args.includes('--json')) {
    io.stdoutWrite(`${JSON.stringify(meetings, null, 2)}\n`);
    return CLI_EXIT_CODES.completed;
  }
  if (meetings.length === 0) {
    io.stdoutWrite('No meetings found.\n');
    return CLI_EXIT_CODES.completed;
  }
  for (const m of meetings) {
    const mins = Math.max(1, Math.round(m.durationMs / 60_000));
    io.stdoutWrite(`${m.id}\t${mins}m\t${m.title}\t${m.bundleDir}\n`);
  }
  return CLI_EXIT_CODES.completed;
}

function resolveTargetMeeting(meetings: readonly DiscoveredMeeting[], target: string | undefined): DiscoveredMeeting | null {
  if (!target || target === 'latest') return meetings[0] ?? null;
  return meetings.find((m) => m.id === target || m.id.startsWith(target)) ?? null;
}

function renderMeetingSections(meeting: DiscoveredMeeting, fromSec: number | null, toSec: number | null): string {
  const notesPath = join(meeting.bundleDir, 'notes.md');
  const transcriptPath = join(meeting.bundleDir, 'transcript.md');
  const notes = existsSync(notesPath) ? readFileSync(notesPath, 'utf8').trim() : '';
  const rawTranscript = existsSync(transcriptPath) ? readFileSync(transcriptPath, 'utf8').trim() : '';
  const transcript = filterTranscriptByWindow(rawTranscript, fromSec, toSec);
  const includeNotes = fromSec === null && toSec === null && notes.length > 0;
  return [...(includeNotes ? [notes] : []), ...(transcript ? [transcript] : [])].join('\n\n---\n\n');
}

function runShow(meetings: readonly DiscoveredMeeting[], args: readonly string[], io: CliIo): number {
  const target = args.find((a) => !a.startsWith('-'));
  const meeting = resolveTargetMeeting(meetings, target);
  if (!meeting) {
    io.stderrWrite(`Meeting not found: ${target ?? '(none)'}\n`);
    return CLI_EXIT_CODES.configError;
  }
  const fromRaw = readFlagValue(args, '--from');
  const toRaw = readFlagValue(args, '--to');
  const output = renderMeetingSections(meeting, fromRaw ? parseClockToSeconds(fromRaw) : null, toRaw ? parseClockToSeconds(toRaw) : null);
  io.stdoutWrite(`${output}\n`);
  return CLI_EXIT_CODES.completed;
}

function extractSearchQuery(args: readonly string[]): string {
  const terms: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '--meeting') {
      i += 1;
    } else if (token && !token.startsWith('-')) {
      terms.push(token);
    }
  }
  return terms.join(' ').trim().toLowerCase();
}

function searchSingleMeeting(meeting: DiscoveredMeeting, query: string, io: CliIo): number {
  const transcriptPath = join(meeting.bundleDir, 'transcript.md');
  if (!existsSync(transcriptPath)) return 0;
  const lines = readFileSync(transcriptPath, 'utf8').split('\n');
  let currentStamp = '00:00';
  let hits = 0;
  for (const line of lines) {
    const stampMatch = line.match(/·\s*(\d{2}:\d{2}(?::\d{2})?)/);
    if (stampMatch?.[1]) currentStamp = stampMatch[1];
    if (line.toLowerCase().includes(query)) {
      io.stdoutWrite(`[${meeting.id} @ ${currentStamp}] ${line.trim()}\n`);
      hits += 1;
    }
  }
  return hits;
}

function runSearch(meetings: readonly DiscoveredMeeting[], args: readonly string[], io: CliIo): number {
  const query = extractSearchQuery(args);
  if (!query) {
    io.stderrWrite('Search query is required.\n');
    return CLI_EXIT_CODES.configError;
  }
  const meetingFilter = readFlagValue(args, '--meeting');
  const scope = meetingFilter ? meetings.filter((m) => m.id === meetingFilter || m.id.startsWith(meetingFilter)) : meetings;
  const totalHits = scope.reduce((sum, m) => sum + searchSingleMeeting(m, query, io), 0);
  if (totalHits === 0) io.stdoutWrite(`No matches for "${query}".\n`);
  return CLI_EXIT_CODES.completed;
}

export function executeMeetingsCommand(args: readonly string[], io: CliIo, cwd = process.cwd()): number {
  const sub = args[0]?.trim().toLowerCase();
  if (!sub || sub === '--help' || sub === '-h' || sub === 'help') {
    io.stdoutWrite(formatMeetingsHelp());
    return CLI_EXIT_CODES.completed;
  }
  const meetings = discoverAllMeetings(cwd);
  if (sub === 'list') return runList(meetings, args.slice(1), io);
  if (sub === 'show') return runShow(meetings, args.slice(1), io);
  if (sub === 'search') return runSearch(meetings, args.slice(1), io);
  io.stderrWrite(`Unknown meetings subcommand: ${sub}\n${formatMeetingsHelp()}`);
  return CLI_EXIT_CODES.configError;
}
