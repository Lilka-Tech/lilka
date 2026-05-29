import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LocalFilesystemContract } from '@/server/lilka/filesystem/domain/contracts/local-filesystem.contract';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';

@Injectable()
export class ReadFileUseCase {
  constructor(
    @InjectPinoLogger(ReadFileUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFilesystem: LocalFilesystemContract,
  ) {}

  async execute(filePath: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Reading file ${filePath}`);

    const content = await this.localFilesystem.readFile(filePath);

    this.logger.info(`File ${filePath} read`);

    return content;
  }
}
