import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { LocalFilesystemContract } from '../contracts/local-filesystem.contract';

@Injectable()
export class ReadFileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly localFilesystem: LocalFilesystemContract,
  ) {}

  async execute(filePath: string): Promise<string> {
    this.logger.info(`Reading file ${filePath}`);

    try {
      const content = await this.localFilesystem.readFile(filePath);

      this.logger.info(`File ${filePath} read`);

      return content;
    } catch (error) {
      this.logger.error(`File ${filePath} read failed: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
