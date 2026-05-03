import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import { FileHasherContract } from '../contracts/file-hasher.contract';
import { FilesystemContract } from '../contracts/filesystem.contract';
import type { DiffFilesResult } from '../dtos/cowork.dto';

@Injectable()
export class DiffFilesUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly filesystem: FilesystemContract,
    private readonly hasher: FileHasherContract,
  ) {}

  async execute(input: { pathA: string; pathB: string }): Promise<Result<DiffFilesResult>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(input)}`, async () => {
      const [bufferA, bufferB, statA, statB] = await Promise.all([
        this.filesystem.readFile(input.pathA),
        this.filesystem.readFile(input.pathB),
        this.filesystem.stat(input.pathA),
        this.filesystem.stat(input.pathB),
      ]);

      const [hashA, hashB] = await Promise.all([this.hasher.hash(bufferA), this.hasher.hash(bufferB)]);

      return {
        identical: hashA === hashB,
        hashA,
        hashB,
        sizeA: statA.size,
        sizeB: statB.size,
      };
    });
  }
}
