import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LocalFilesystemContract } from '@/server/lilka/filesystem/domain/contracts/local-filesystem.contract';
import { FilesystemSnapshotEntity } from '../entities/filesystem-snapshot.entity';

@Injectable()
export class DeleteDirectoryUseCase {
  constructor(
    @InjectPinoLogger(DeleteDirectoryUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFs: LocalFilesystemContract,
  ) {}

  async execute(path: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info({ path }, 'Deleting directory');

    const result = await this.localFs.deleteDirectory(path);

    this.logger.info({ path }, 'Directory deleted');

    return result;
  }
}
