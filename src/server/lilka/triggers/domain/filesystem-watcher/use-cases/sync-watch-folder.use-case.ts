import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { SyncWatchContract } from '../contracts/sync-watch.contract';

@Injectable()
export class SubscribeFolderChangesUseCase {
  constructor(
    @InjectPinoLogger(SubscribeFolderChangesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly folderWatch: SyncWatchContract,
    private readonly fileValidation: FileValidationService,
  ) {}

  async *execute(folderPath: string, signal?: AbortSignal, options?: { recursive?: boolean; projectRoot?: string }): AsyncGenerator<string[]> {
    this.logger.info({ folderPath, recursive: options?.recursive ?? false }, 'Subscribing folder changes');

    const validatedPath = await this.fileValidation.validatePath(folderPath, options?.projectRoot);
    // `validatePath` resolves symlinks for safe filesystem access. Keep events
    // in the caller's path namespace, though: clients compare them with paths
    // received from listDirectory/readFile, which may intentionally retain a
    // logical macOS alias such as /var instead of /private/var.
    const reportedRoot = path.resolve(folderPath);

    for await (const changedPaths of this.folderWatch.subscribe(validatedPath, signal, options)) {
      if (changedPaths.length === 0) {
        yield [];
        continue;
      }
      yield changedPaths.map((changedPath) => path.resolve(reportedRoot, path.relative(validatedPath, changedPath)));
    }

    this.logger.info({ folderPath: validatedPath }, 'Folder changes subscription completed');
  }
}
