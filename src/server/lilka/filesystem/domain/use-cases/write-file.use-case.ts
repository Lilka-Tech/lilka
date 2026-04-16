import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { FileValidationService } from '../services/file-validation.service';

@Injectable()
export class WriteFileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly fileValidator: FileValidationService,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(filePath: string, content: string): Promise<{ success: boolean }> {
    this.logger.info(`input=${JSON.stringify({ filePath })}`);
    try {
      const validatedPath = this.fileValidator.validatePath(filePath);
      const dir = dirname(validatedPath);
      await mkdir(dir, { recursive: true });
      await writeFile(validatedPath, content, 'utf-8');
      this.eventPublisher.publish('filesystem.updated', { path: validatedPath });
      this.logger.info(`completed`);
      return { success: true };
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
