import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { FilesystemVersioningEntity } from '../entities/filesystem-versioning.entity';
import { FilesystemVersioningRepository } from '../repositories/filesystem-versioning.repository';

@Injectable()
export class MarkRolledBackUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repository: FilesystemVersioningRepository,
  ) {}

  async execute(id: UUID): Promise<FilesystemVersioningEntity> {
    this.logger.info({ id }, 'Marking versioning as rolled back');

    return this.repository.markRolledBack(id);
  }
}
