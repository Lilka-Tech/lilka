import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';
import { LocalFilesystemContract } from '../contracts/local-filesystem.contract';

@Injectable()
export class ReadFileBinaryUseCase {
  constructor(
    @InjectPinoLogger(ReadFileBinaryUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFilesystem: LocalFilesystemContract,
  ) {}

  async execute(filePath: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Reading binary file ${filePath}`);

    const file = await this.localFilesystem.readFileBinary(filePath);

    this.logger.info(`Binary file ${filePath} read`);

    return file;
  }
}
