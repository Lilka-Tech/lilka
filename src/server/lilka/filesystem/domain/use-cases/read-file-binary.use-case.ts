import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FilesystemEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-entry.entity';
import { LocalFilesystemContract } from '../contracts/local-filesystem.contract';

@Injectable()
export class ReadFileBinaryUseCase {
  constructor(
    @InjectPinoLogger(ReadFileBinaryUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFilesystem: LocalFilesystemContract,
  ) {}

  async execute(filePath: string, projectRoot?: string): Promise<FilesystemEntryEntity> {
    this.logger.info(`Reading binary file ${filePath}`);

    const file = await this.localFilesystem.readFileBinary(filePath, projectRoot);

    this.logger.info(`Binary file ${filePath} read`);

    return file;
  }
}
