import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LocalFilesystemContract } from '@/server/lilka/filesystem/domain/contracts/local-filesystem.contract';
import { FilesystemEntryEntity } from '../entities/filesystem-entry.entity';

@Injectable()
export class WriteFileBinaryUseCase {
  constructor(
    @InjectPinoLogger(WriteFileBinaryUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFs: LocalFilesystemContract,
  ) {}

  async execute(path: string, base64: string, projectRoot?: string): Promise<FilesystemEntryEntity> {
    this.logger.info({ path }, 'Writing binary file');

    const buffer = Buffer.from(base64, 'base64');
    const result = await this.localFs.writeRawFile(path, buffer, projectRoot);

    this.logger.info({ path }, 'Binary file written');

    return result;
  }
}
