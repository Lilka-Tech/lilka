import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LocalFilesystemContract } from '@/server/lilka/filesystem/domain/contracts/local-filesystem.contract';
import { FilesystemEntryEntity } from '../entities/filesystem-entry.entity';

@Injectable()
export class DeleteDirectoryUseCase {
  constructor(
    @InjectPinoLogger(DeleteDirectoryUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFs: LocalFilesystemContract,
  ) {}

  async execute(path: string, projectRoot?: string): Promise<FilesystemEntryEntity> {
    this.logger.info({ path }, 'Deleting directory');

    const result = await this.localFs.deleteDirectory(path, projectRoot);

    this.logger.info({ path }, 'Directory deleted');

    return result;
  }
}
