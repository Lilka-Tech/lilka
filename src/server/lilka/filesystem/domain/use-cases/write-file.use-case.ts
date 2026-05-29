import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LocalFilesystemContract } from '@/server/lilka/filesystem/domain/contracts/local-filesystem.contract';
import { FilesystemSnapshotEntity } from '../entities/filesystem-snapshot.entity';

@Injectable()
export class WriteFileUseCase {
  constructor(
    @InjectPinoLogger(WriteFileUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFs: LocalFilesystemContract,
  ) {}

  async execute(path: string, content: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info({ path }, 'Writing file');

    const result = await this.localFs.writeFile(path, content);

    this.logger.info({ path }, 'File written');

    return result;
  }
}
