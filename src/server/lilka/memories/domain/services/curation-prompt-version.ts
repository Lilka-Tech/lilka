import { createHash } from 'node:crypto';

/** Fingerprint the task's actual curation instructions, not a mutable seed label.
 * This does not represent the entire model request or its evidence payload. */
export function curationPromptVersion(input: string): string {
  return `curation-task-sha256:${createHash('sha256').update(input).digest('hex')}`;
}
