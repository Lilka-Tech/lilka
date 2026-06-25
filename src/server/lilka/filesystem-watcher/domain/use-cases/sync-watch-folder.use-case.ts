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

  async *execute(
    folderPath: string,
    signal?: AbortSignal,
    options?: { recursive?: boolean; projectRoot?: string },
  ): AsyncGenerator<boolean> {
    this.logger.info({ folderPath, recursive: options?.recursive ?? false }, 'Subscribing folder changes');

    const validatedPath = await this.fileValidation.validatePath(folderPath, options?.projectRoot);

    yield* this.folderWatch.subscribe(validatedPath, signal, options);

    this.logger.info({ folderPath: validatedPath }, 'Folder changes subscription completed');
  }
}
