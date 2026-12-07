import { BadRequestException } from '@nestjs/common';
import type { FileInput } from '../services/cloud-project-file.service';

/**
 * Secrets live in the cloud vault (AD-003/AD-008), never as project files (CLOUD-04). This guard
 * rejects any file whose path is a well-known secret location before it can reach the store.
 */
const SECRET_PATH_PATTERNS: RegExp[] = [
  /(^|\/)\.env(\.[^/]+)?$/i, // .env, .env.local, .env.production
  /(^|\/)secrets?(\/|$)/i, // a secrets/ or secret/ directory
  /(^|\/)\.secrets?$/i, // .secret / .secrets file
];

export function isSecretPath(path: string): boolean {
  return SECRET_PATH_PATTERNS.some((pattern) => pattern.test(path));
}

export function assertNoSecretFiles(files: Array<Pick<FileInput, 'path'>>): void {
  const offending = files.find((file) => isSecretPath(file.path));
  if (offending) throw new BadRequestException(`Secrets must not be stored as project files: ${offending.path}`);
}
