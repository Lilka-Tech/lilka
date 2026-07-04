import { BadRequestException } from '@nestjs/common';

export type TranscriptionDependency = 'ffmpeg' | 'whisper';

export const TRANSCRIPTION_DEPENDENCY_INSTALL = {
  ffmpeg: {
    macos: 'brew install ffmpeg',
    linux: 'sudo apt update && sudo apt install ffmpeg -y',
  },
  whisper: {
    macos: 'pipx install openai-whisper && pipx ensurepath',
    linux: 'pipx install openai-whisper && pipx ensurepath',
  },
} as const;

export function formatTranscriptionPrerequisiteHint(missing: TranscriptionDependency[] = ['ffmpeg', 'whisper']): string {
  const unique = [...new Set(missing)];
  const installLines = unique.flatMap((dependency) => [
    `${dependency} (macOS): ${TRANSCRIPTION_DEPENDENCY_INSTALL[dependency].macos}`,
    `${dependency} (Linux): ${TRANSCRIPTION_DEPENDENCY_INSTALL[dependency].linux}`,
  ]);

  return [
    'This transcription tool requires local prerequisites that may be missing.',
    'Install them with run_shell, then retry transcribe_audio or transcribe_video:',
    ...installLines.map((line) => `- ${line}`),
    'After installing whisper with pipx, run `pipx ensurepath` or restart the Lilka server if the command is still not found.',
  ].join('\n');
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function getErrorCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function getErrorStderr(error: unknown): string {
  if (error && typeof error === 'object' && 'stderr' in error) {
    const stderr = (error as { stderr?: unknown }).stderr;
    return typeof stderr === 'string' ? stderr : '';
  }
  return '';
}

export function inferMissingTranscriptionDependencies(error: unknown, command?: string): TranscriptionDependency[] {
  const message = `${getErrorMessage(error)} ${getErrorStderr(error)}`.toLowerCase();
  const missing: TranscriptionDependency[] = [];

  if (
    command === 'ffmpeg' ||
    command === 'ffprobe' ||
    message.includes('ffmpeg') ||
    message.includes('ffprobe') ||
    (getErrorCode(error) === 'ENOENT' && command !== 'whisper')
  ) {
    missing.push('ffmpeg');
  }

  if (command === 'whisper' || message.includes('whisper') || message.includes('openai-whisper')) {
    missing.push('whisper');
  }

  if (missing.length === 0 && (getErrorCode(error) === 'ENOENT' || message.includes('not found') || message.includes('no such file'))) {
    return ['ffmpeg', 'whisper'];
  }

  return missing;
}

export function buildTranscriptionError(options: {
  step: string;
  error: unknown;
  command?: string;
  likelyMissing?: TranscriptionDependency[];
}): BadRequestException {
  const baseMessage = getErrorMessage(options.error).trim();
  const stderr = getErrorStderr(options.error).trim();
  const inferredMissing = options.likelyMissing ?? inferMissingFromCommand(options.command, options.error);
  const details = [baseMessage, stderr].filter(Boolean).join('\n');

  return new BadRequestException(
    [`Transcription failed during ${options.step}.`, details, '', formatTranscriptionPrerequisiteHint(inferredMissing)].filter(Boolean).join('\n'),
  );
}

function inferMissingFromCommand(command: string | undefined, error: unknown): TranscriptionDependency[] {
  if (command === 'ffmpeg' || command === 'ffprobe') return ['ffmpeg'];
  if (command === 'whisper') return ['whisper'];
  return inferMissingTranscriptionDependencies(error, command);
}
