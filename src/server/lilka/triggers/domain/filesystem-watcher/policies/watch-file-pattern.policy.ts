export class WatchFilePatternError extends Error {
  constructor(
    message: string,
    readonly code: 'missing' | 'too_long' | 'unsafe' | 'invalid',
  ) {
    super(message);
    this.name = 'WatchFilePatternError';
  }
}

const MAX_FILE_PATTERN_LENGTH = 256;
const UNSAFE_PATTERN_SHAPES = [/\([^)]*[+*][^)]*\)[+*?{]/, /\([^)]*\{[^)]*\}[^)]*\)[+*?{]/, /\.\*[+*{]/, /\(([^)]*\|[^)]*)\)[+*{]/];

export function compileWatchFilePattern(pattern: string): RegExp {
  if (!pattern) {
    throw new WatchFilePatternError('File pattern cannot be empty', 'missing');
  }

  if (pattern.length > MAX_FILE_PATTERN_LENGTH) {
    throw new WatchFilePatternError(`File pattern cannot exceed ${MAX_FILE_PATTERN_LENGTH} characters`, 'too_long');
  }

  if (UNSAFE_PATTERN_SHAPES.some((unsafePattern) => unsafePattern.test(pattern))) {
    throw new WatchFilePatternError('File pattern is too broad or expensive for persistent watch filtering', 'unsafe');
  }

  try {
    return new RegExp(pattern);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new WatchFilePatternError(`Invalid file pattern: ${reason}`, 'invalid');
  }
}
