import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { FileHasherContract } from '../../domain/contracts/file-hasher.contract';

@Injectable()
export class FileHasherAdapter implements FileHasherContract {
  async hash(buffer: Buffer): Promise<string> {
    return createHash('sha256').update(buffer).digest('hex');
  }
}
