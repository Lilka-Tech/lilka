import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FilesystemVersioningEntity } from '../entities/filesystem-versioning.entity';
import { FilesystemVersioningRepository } from '../repositories/filesystem-versioning.repository';

@Injectable()
export class MarkFailedUseCase {
  constructor(
    @InjectPinoLogger(MarkFailedUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: FilesystemVersioningRepository,
  ) {}

  async execute(id: UUID, error: string): Promise<FilesystemVersioningEntity> {
    this.logger.info({ id, error }, 'Marking versioning as failed');

    const versioning = await this.repository.markFailed(id, error);

    this.logger.info({ id }, 'Versioning marked as failed');

    return versioning;
  }
}
