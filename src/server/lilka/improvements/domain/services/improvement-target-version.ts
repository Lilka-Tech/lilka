import { createHash } from 'node:crypto';
export function improvementTargetVersion(content: string | null): string {
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}
