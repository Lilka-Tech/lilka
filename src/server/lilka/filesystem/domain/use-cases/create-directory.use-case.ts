import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LocalFilesystemContract } from '@/server/lilka/filesystem/domain/contracts/local-filesystem.contract';
import { FilesystemSnapshotEntity } from '../entities/filesystem-snapshot.entity';

@Injectable()
export class CreateDirectoryUseCase {
  constructor(
    @InjectPinoLogger(CreateDirectoryUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFs: LocalFilesystemContract,
  ) {}

  async execute(path: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info({ path }, 'Creating directory');

    const result = await this.localFs.createDirectory(path);

    this.logger.info({ path }, 'Directory created');

    return result;
  }
}
