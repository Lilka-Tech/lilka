import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { FilesystemWatchContract } from '../contracts/filesystem-watch.contract';
import type { WorkspaceChangeEvent } from '../dtos/filesystem.dto';

@Injectable()
export class SubscribeWorkspaceChangesUseCase {
  constructor(
    private readonly filesystemWatch: FilesystemWatchContract,
    private readonly logger: PinoLogger,
  ) {}

  async *execute(rootPath: string): AsyncGenerator<WorkspaceChangeEvent> {
    this.logger.debug(`input=${JSON.stringify({ rootPath })}`);
    try {
      yield* this.filesystemWatch.subscribe(rootPath);
      this.logger.debug('completed');
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
