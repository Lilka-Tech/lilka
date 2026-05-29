import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FilesystemWatcherEntity } from '../entities/filesystem-watcher.entity';
import { FilesystemWatcherRepository } from '../repositories/filesystem-watcher.repository';

@Injectable()
export class DeleteWatcherUseCase {
  constructor(
    @InjectPinoLogger(DeleteWatcherUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: FilesystemWatcherRepository,
  ) {}

  async execute(id: UUID): Promise<FilesystemWatcherEntity> {
    this.logger.info(`Deleting filesystem watcher with id ${id}`);

    const deleted = await this.repository.delete(id);

    this.logger.info(`Filesystem watcher with id ${id} deleted`);

    return deleted;
  }
}
