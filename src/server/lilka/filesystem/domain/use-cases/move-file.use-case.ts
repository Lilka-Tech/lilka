import { mkdir, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { FileValidationService } from '../services/file-validation.service';

@Injectable()
export class MoveFileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly fileValidator: FileValidationService,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(sourcePath: string, destinationPath: string): Promise<{ success: boolean }> {
    this.logger.info(`input=${JSON.stringify({ sourcePath, destinationPath })}`);
    try {
      const validatedSource = this.fileValidator.validatePath(sourcePath);
      const validatedDest = this.fileValidator.validatePath(destinationPath);
      const destDir = dirname(validatedDest);
      await mkdir(destDir, { recursive: true });
      await rename(validatedSource, validatedDest);
      this.eventPublisher.publish('filesystem.updated', {
        source: validatedSource,
        destination: validatedDest,
      });
      this.logger.info(`completed`);
      return { success: true };
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
