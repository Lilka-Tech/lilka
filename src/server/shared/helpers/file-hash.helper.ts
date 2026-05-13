import { createHash } from 'node:crypto';

export class FileHashHelper {
  static hash(buffer: Buffer): string {
    return createHash('sha256').update(buffer).digest('hex');
  }
}
