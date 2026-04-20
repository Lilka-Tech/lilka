import { realpath, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { parse, relative } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { ALLOWED_BASE_PATHS, FileValidationService } from '../services/file-validation.service';

@Injectable()
export class DeleteDirectoryUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly fileValidator: FileValidationService,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(dirPath: string): Promise<{ success: boolean }> {
    this.logger.info(`input=${JSON.stringify({ dirPath })}`);
    try {
      const validatedPath = this.fileValidator.validatePath(dirPath);
      const stats = await stat(validatedPath);
      if (!stats.isDirectory()) {
        this.logger.error(`error=Cannot delete files with deleteDirectory. Use deleteFile instead.`);
        throw new Error('Cannot delete files with deleteDirectory. Use deleteFile instead.');
      }

      const resolvedReal = await realpath(validatedPath);

      assertNotProtected(validatedPath);
      assertNotProtected(resolvedReal);
      assertWithinAllowedBases(resolvedReal);

      await rm(validatedPath, { recursive: true, force: true });
      this.eventPublisher.publish('filesystem.deleted', { path: validatedPath });
      this.logger.info(`completed`);
      return { success: true };
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

function assertNotProtected(absolutePath: string): void {
  const protectedPaths = new Set<string>([homedir(), process.cwd(), parse(absolutePath).root, '/', ...ALLOWED_BASE_PATHS]);
  if (protectedPaths.has(absolutePath)) {
    throw new Error(`Refusing to delete protected directory "${absolutePath}"`);
  }
}

function assertWithinAllowedBases(absolutePath: string): void {
  const isAllowed = ALLOWED_BASE_PATHS.some((base) => {
    try {
      const rel = relative(base, absolutePath);
      return !rel.startsWith('..');
    } catch {
      return false;
    }
  });
  if (!isAllowed) {
    throw new Error(`Refusing to delete directory outside allowed bases: "${absolutePath}"`);
  }
}
