import { cp, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { FileValidationService } from '../services/file-validation.service';

@Injectable()
export class CopyPathUseCase {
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
      await mkdir(dirname(validatedDest), { recursive: true });
      await cp(validatedSource, validatedDest, {
        recursive: true,
        errorOnExist: true,
        force: false,
      });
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
