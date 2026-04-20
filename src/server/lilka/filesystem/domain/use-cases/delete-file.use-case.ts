import { realpath, rm, stat } from 'node:fs/promises';
import { relative } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { ALLOWED_BASE_PATHS, FileValidationService } from '../services/file-validation.service';

@Injectable()
export class DeleteFileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly fileValidator: FileValidationService,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(filePath: string): Promise<{ success: boolean }> {
    this.logger.info(`input=${JSON.stringify({ filePath })}`);
    try {
      const validatedPath = this.fileValidator.validatePath(filePath);
      const stats = await stat(validatedPath);
      if (stats.isDirectory()) {
        this.logger.error(`error=Cannot delete directories with deleteFile. Use a dedicated endpoint.`);
        throw new Error('Cannot delete directories with deleteFile. Use a dedicated endpoint.');
      }

      const resolvedReal = await realpath(validatedPath);
      const withinAllowed = ALLOWED_BASE_PATHS.some((base) => {
        try {
          const rel = relative(base, resolvedReal);
          return !rel.startsWith('..');
        } catch {
          return false;
        }
      });
      if (!withinAllowed) {
        throw new Error(`Refusing to delete file whose target resolves outside allowed bases: "${resolvedReal}"`);
      }

      await rm(validatedPath);
      this.eventPublisher.publish('filesystem.deleted', { path: validatedPath });
      this.logger.info(`completed`);
      return { success: true };
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
