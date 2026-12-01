import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { FilesystemWatcherEntity } from '../entities/filesystem-watcher.entity';
import { FilesystemWatcherRepository } from '../repositories/filesystem-watcher.repository';

@Injectable()
export class UpdateWatcherUseCase {
  constructor(
    @InjectPinoLogger(UpdateWatcherUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: FilesystemWatcherRepository,
  ) {}

  async execute(id: UUID, data: DeepPartial<FilesystemWatcherEntity>): Promise<FilesystemWatcherEntity> {
    this.logger.info(`Updating filesystem watcher with id ${id} and data ${JSON.stringify(data)}`);

    const watcher = await this.repository.update(id, data);

    this.logger.info(`Filesystem watcher with id ${id} updated`);

    return watcher;
  }
}
