import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { FilesystemVersioningEntity } from '../entities/filesystem-versioning.entity';
import { FilesystemVersioningRepository } from '../repositories/filesystem-versioning.repository';

@Injectable()
export class MarkRolledBackUseCase {
  constructor(
    @InjectPinoLogger(MarkRolledBackUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: FilesystemVersioningRepository,
  ) {}

  async execute(id: UUID): Promise<FilesystemVersioningEntity> {
    this.logger.info({ id }, 'Marking versioning as rolled back');

    const versioning = await this.repository.markRolledBack(id);

    this.logger.info({ id }, 'Versioning marked as rolled back');

    return versioning;
  }
}
