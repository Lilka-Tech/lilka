import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SyncWatchContract } from '../contracts/sync-watch.contract';

@Injectable()
export class SubscribeFolderChangesUseCase {
  constructor(
    @InjectPinoLogger(SubscribeFolderChangesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly folderWatch: SyncWatchContract,
  ) {}

  async *execute(folderPath: string, signal?: AbortSignal, options?: { recursive?: boolean }): AsyncGenerator<boolean> {
    this.logger.info({ folderPath, recursive: options?.recursive ?? false }, 'Subscribing folder changes');

    yield* this.folderWatch.subscribe(folderPath, signal, options);

    this.logger.info({ folderPath }, 'Folder changes subscription completed');
  }
}
