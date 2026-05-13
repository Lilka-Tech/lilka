import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { FilesystemVersioningEntity } from '../entities/filesystem-versioning.entity';
import { FilesystemVersioningRepository } from '../repositories/filesystem-versioning.repository';

@Injectable()
export class MarkFailedUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repository: FilesystemVersioningRepository,
  ) {}

  async execute(id: UUID, error: string): Promise<FilesystemVersioningEntity> {
    this.logger.info({ id, error }, 'Marking versioning as failed');

    return this.repository.markFailed(id, error);
  }
}
