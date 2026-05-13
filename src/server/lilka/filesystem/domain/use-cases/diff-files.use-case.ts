import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';
import { FileHashHelper } from '../../../../shared/helpers/file-hash.helper';
import { GetFileStatUseCase } from './get-file-stat.use-case';
import { ReadFileBinaryUseCase } from './read-file-binary.use-case';

@Injectable()
export class DiffFilesUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly readFileBinaryUseCase: ReadFileBinaryUseCase,
    private readonly getFileStatUseCase: GetFileStatUseCase,
  ) {}

  async execute(input: { pathA: string; pathB: string }): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Diffing files ${input.pathA} and ${input.pathB}`);

    try {
      const [fileA, fileB, statA, statB] = await Promise.all([
        this.readFileBinaryUseCase.execute(input.pathA),
        this.readFileBinaryUseCase.execute(input.pathB),
        this.getFileStatUseCase.execute(input.pathA),
        this.getFileStatUseCase.execute(input.pathB),
      ]);

      const hashA = FileHashHelper.hash(Buffer.from(fileA.base64 ?? '', 'base64'));
      const hashB = FileHashHelper.hash(Buffer.from(fileB.base64 ?? '', 'base64'));
      const diff = new FilesystemSnapshotEntity();

      diff.identical = hashA === hashB;
      diff.hashA = hashA;
      diff.hashB = hashB;
      diff.sizeA = statA.size ?? 0;
      diff.sizeB = statB.size ?? 0;

      this.logger.info(`Files ${input.pathA} and ${input.pathB} diffed`);

      return diff;
    } catch (error) {
      this.logger.error(`File diff failed: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
