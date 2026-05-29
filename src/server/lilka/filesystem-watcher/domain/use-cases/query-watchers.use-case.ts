import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FilesystemWatcherEntity } from '../entities/filesystem-watcher.entity';
import { FilesystemWatcherRepository } from '../repositories/filesystem-watcher.repository';

@Injectable()
export class QueryWatchersUseCase {
  constructor(
    @InjectPinoLogger(QueryWatchersUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: FilesystemWatcherRepository,
  ) {}

  async execute(): Promise<FilesystemWatcherEntity[]> {
    this.logger.info('Querying filesystem watchers');

    const watchers = await this.repository.findAll();

    this.logger.info(`Filesystem watchers found: ${watchers.length}`);

    return watchers;
  }
}
