import { createHash } from 'node:crypto';
import { canonicalize } from '../cloud-manifest';
import { type CloudAppRevisionInput, CloudAppRevisionInputSchema } from '../dtos/cloud-app-revision.dto';

export class CloudAppComposition {
  static create(input: CloudAppRevisionInput): { digest: string; manifest: CloudAppRevisionInput } {
    const value = CloudAppRevisionInputSchema.parse(input);
    const manifest = {
      appId: value.appId,
      files: CloudAppComposition.sortUnique(value.files, 'path'),
      agencies: CloudAppComposition.sortUnique(value.agencies, 'name'),
      modules: CloudAppComposition.sortUnique(value.modules, 'name'),
      secrets: CloudAppComposition.sortUnique(value.secrets, 'name'),
    };
    const digest = 'sha256:' + createHash('sha256').update(canonicalize(manifest)).digest('hex');
    return { digest, manifest };
  }

  private static sortUnique<T extends Record<K, string>, K extends keyof T>(items: T[], key: K): T[] {
    const names = new Set(items.map((item) => item[key]));
    if (names.size !== items.length) throw new Error('Duplicate app composition reference');
    return [...items].sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0));
  }
}
