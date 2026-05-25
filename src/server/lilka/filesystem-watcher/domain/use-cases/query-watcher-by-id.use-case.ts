import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { FilesystemWatcherEntity } from '../entities/filesystem-watcher.entity';
import { FilesystemWatcherRepository } from '../repositories/filesystem-watcher.repository';

@Injectable()
export class QueryWatcherByIdUseCase {
  constructor(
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
