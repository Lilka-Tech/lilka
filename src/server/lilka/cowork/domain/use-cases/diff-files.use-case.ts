import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { FileHasherContract } from '../contracts/file-hasher.contract';
import { FilesystemContract } from '../contracts/filesystem.contract';
import type { DiffFilesResult } from '../types/cowork.types';

@Injectable()
export class DiffFilesUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly filesystem: FilesystemContract,
    private readonly hasher: FileHasherContract,
  ) {}

  async execute(input: { pathA: string; pathB: string }): Promise<DiffFilesResult> {
    this.logger.info(`input=${JSON.stringify(input)}`);
    try {
      const [bufferA, bufferB, statA, statB] = await Promise.all([
        this.filesystem.readFile(input.pathA),
        this.filesystem.readFile(input.pathB),
        this.filesystem.stat(input.pathA),
        this.filesystem.stat(input.pathB),
      ]);

      const [hashA, hashB] = await Promise.all([this.hasher.hash(bufferA), this.hasher.hash(bufferB)]);

      const result: DiffFilesResult = {
        identical: hashA === hashB,
        hashA,
        hashB,
        sizeA: statA.size,
        sizeB: statB.size,
      };
      this.logger.info(`completed identical=${result.identical}`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
