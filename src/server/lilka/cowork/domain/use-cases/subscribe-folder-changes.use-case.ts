import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { FolderWatchContract } from '../contracts/folder-watch.contract';
import type { FolderChangeEvent } from '../dtos/cowork.dto';

@Injectable()
export class SubscribeFolderChangesUseCase {
  constructor(
    private readonly folderWatch: FolderWatchContract,
    private readonly logger: PinoLogger,
  ) {}

  async *execute(folderPath: string): AsyncGenerator<FolderChangeEvent> {
    this.logger.info(`input=${JSON.stringify({ folderPath })}`);
    try {
      yield* this.folderWatch.subscribe(folderPath);
      this.logger.info('completed');
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
