import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { FilesystemWatcherEntity } from '../entities/filesystem-watcher.entity';
import { FilesystemWatcherRepository } from '../repositories/filesystem-watcher.repository';

@Injectable()
export class CreateWatcherUseCase {
  constructor(
    @InjectPinoLogger(CreateWatcherUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: FilesystemWatcherRepository,
  ) {}

  async execute(data: DeepPartial<FilesystemWatcherEntity>): Promise<FilesystemWatcherEntity> {
    this.logger.info(`Creating filesystem watcher with data ${JSON.stringify(data)}`);

    const saved = await this.repository.create(data);

    this.logger.info(`Filesystem watcher with id ${saved.id} created`);

    return saved;
  }
}
