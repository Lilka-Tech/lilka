import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { FilesystemWatcherEntity } from '../entities/filesystem-watcher.entity';
import { FilesystemWatcherRepository } from '../repositories/filesystem-watcher.repository';

@Injectable()
export class QueryWatcherByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryWatcherByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: FilesystemWatcherRepository,
  ) {}

  async execute(id: UUID): Promise<FilesystemWatcherEntity> {
    this.logger.info(`Querying filesystem watcher with id ${id}`);

    const watcher = await this.repository.findById(id);

    this.logger.info(`Filesystem watcher with id ${id} found`);

    return watcher;
  }
}
