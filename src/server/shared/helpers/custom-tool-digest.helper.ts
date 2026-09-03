import { createHash } from 'node:crypto';
import { canonicalToolArtifactValue } from '@/server/shared/schemas/custom-tool.schema';

export function customToolDigest(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalToolArtifactValue(value)))
    .digest('hex');
}
