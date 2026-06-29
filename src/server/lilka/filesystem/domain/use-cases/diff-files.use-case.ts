import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FilesystemEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-entry.entity';
import { FileHashHelper } from '../../../../shared/helpers/file-hash.helper';
import { GetFileStatUseCase } from './get-file-stat.use-case';
import { ReadFileBinaryUseCase } from './read-file-binary.use-case';

@Injectable()
export class DiffFilesUseCase {
  constructor(
    @InjectPinoLogger(DiffFilesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly readFileBinaryUseCase: ReadFileBinaryUseCase,
    private readonly getFileStatUseCase: GetFileStatUseCase,
  ) {}

  async execute(input: { pathA: string; pathB: string; projectRoot?: string }): Promise<FilesystemEntryEntity> {
    this.logger.info(`Diffing files ${input.pathA} and ${input.pathB}`);

    const [fileA, fileB, statA, statB] = await Promise.all([
      this.readFileBinaryUseCase.execute(input.pathA, input.projectRoot),
      this.readFileBinaryUseCase.execute(input.pathB, input.projectRoot),
      this.getFileStatUseCase.execute(input.pathA, input.projectRoot),
      this.getFileStatUseCase.execute(input.pathB, input.projectRoot),
    ]);

    const hashA = FileHashHelper.hash(Buffer.from(fileA.base64 ?? '', 'base64'));
    const hashB = FileHashHelper.hash(Buffer.from(fileB.base64 ?? '', 'base64'));
    const diff = new FilesystemEntryEntity();

    diff.identical = hashA === hashB;
    diff.hashA = hashA;
    diff.hashB = hashB;
    diff.sizeA = statA.size ?? 0;
    diff.sizeB = statB.size ?? 0;

    this.logger.info(`Files ${input.pathA} and ${input.pathB} diffed`);

    return diff;
  }
}
