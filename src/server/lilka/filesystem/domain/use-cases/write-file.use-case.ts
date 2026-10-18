import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LocalFilesystemContract } from '@/server/lilka/filesystem/domain/contracts/local-filesystem.contract';
import { FilesystemEntryEntity } from '../entities/filesystem-entry.entity';

@Injectable()
export class WriteFileUseCase {
  constructor(
    @InjectPinoLogger(WriteFileUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFs: LocalFilesystemContract,
  ) {}

  async execute(path: string, content: string, projectRoot?: string, createOnly = false): Promise<FilesystemEntryEntity> {
    this.logger.info({ path }, 'Writing file');

    const result = await this.localFs.writeFile(path, content, projectRoot, createOnly);

    this.logger.info({ path }, 'File written');

    return result;
  }
}
