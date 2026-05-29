import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial, QueryDeepPartialEntity, Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { FilesystemWatcherEntity } from '../entities/filesystem-watcher.entity';

@Injectable()
export class FilesystemWatcherRepository {
  constructor(
    @InjectRepository(FilesystemWatcherEntity)
    private readonly repository: Repository<FilesystemWatcherEntity>,
    @InjectPinoLogger(FilesystemWatcherRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findAll(): Promise<FilesystemWatcherEntity[]> {
    this.logger.info('Querying all filesystem watchers');

    const watchers = await this.repository.find({
      relations: ['agency'],
    });

    this.logger.info(`Found ${watchers.length} filesystem watchers`);

    return watchers;
  }

  async findById(id: UUID): Promise<FilesystemWatcherEntity> {
    this.logger.info(`Querying filesystem watcher with id ${id}`);

    const watcher = await this.repository.findOne({
      where: { id },
      relations: ['agency'],
    });

    if (!watcher) {
      this.logger.error(`Filesystem watcher with id ${id} not found`);
      throw new NotFoundException(`Filesystem watcher with id ${id} not found`);
    }

    this.logger.info(`Filesystem watcher with id ${id} found`);

    return watcher;
  }

  async create(data: DeepPartial<FilesystemWatcherEntity>): Promise<FilesystemWatcherEntity> {
    this.logger.info(`Creating filesystem watcher with data ${JSON.stringify(data)}`);

    const result = await this.repository.save(data);

    this.logger.info(`Filesystem watcher with id ${result.id} created`);

    return result;
  }

  async update(id: UUID, data: DeepPartial<FilesystemWatcherEntity>): Promise<FilesystemWatcherEntity> {
    this.logger.info(`Updating filesystem watcher with id ${id} and data ${JSON.stringify(data)}`);

    await this.repository.update(id, data as QueryDeepPartialEntity<FilesystemWatcherEntity>);

    this.logger.info(`Filesystem watcher with id ${id} updated`);

    return await this.findById(id);
  }

  async delete(id: UUID): Promise<FilesystemWatcherEntity> {
    this.logger.info(`Deleting filesystem watcher with id ${id}`);

    const watcher = await this.findById(id);

    await this.repository.delete(id);

    this.logger.info(`Filesystem watcher with id ${id} deleted`);

    return watcher;
  }
}
