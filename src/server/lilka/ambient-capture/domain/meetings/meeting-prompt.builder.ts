import { join } from 'node:path';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { sanitizeExternalLabel } from '../meetings/meeting-catalog';

export interface ProjectAgentsTarget {
  localFolderPath?: string | null;
  harnessRepositoryPath?: string | null;
}

export function resolveGlobalCapturesRoot(env: NodeJS.ProcessEnv = process.env): string {
  return join(resolveDotAgentsUserRoot(env), 'captures');
}

export function resolveGlobalMeetingsRoot(env: NodeJS.ProcessEnv = process.env): string {
  return join(resolveDotAgentsUserRoot(env), 'meetings');
}

export function resolveProjectAgentsRoot(project: ProjectAgentsTarget): string | null {
  const dedicated = project.harnessRepositoryPath?.trim();
  if (dedicated) return dedicated;
  const folder = project.localFolderPath?.trim();
  if (folder) return join(folder, '.agents');
  return null;
}

export interface MeetingPromptInput {
  id: string;
  title: string;
  bundleDir: string;
  cliCommand?: string;
}

export function buildMeetingClipboardPrompt(input: MeetingPromptInput): string {
  const safeTitle = sanitizeExternalLabel(input.title, 'Reunião', 120);
  const cli = input.cliCommand?.trim() || 'lilka';
  return [
    `Use my Lilka meeting "${safeTitle}" as context.`,
    '',
    'Read its notes and transcript:',
    `  ${cli} meetings show ${input.id} --md`,
    '',
    'Find a topic, then read around the time it came up:',
    `  ${cli} meetings search --meeting ${input.id} "<words>"`,
    `  ${cli} meetings show ${input.id} --from <mm:ss> --to <mm:ss> --md`,
    '',
    `Files: ${input.bundleDir} (notes.md, transcript.md, meeting.json)`,
  ].join('\n');
}
