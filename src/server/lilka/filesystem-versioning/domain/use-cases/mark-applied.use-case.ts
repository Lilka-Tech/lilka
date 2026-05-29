import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { FilesystemVersioningEntity } from '../entities/filesystem-versioning.entity';
import { FilesystemVersioningRepository } from '../repositories/filesystem-versioning.repository';

@Injectable()
export class MarkAppliedUseCase {
  constructor(
    @InjectPinoLogger(MarkAppliedUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: FilesystemVersioningRepository,
  ) {}

  async execute(id: UUID): Promise<FilesystemVersioningEntity> {
    this.logger.info({ id }, 'Marking versioning as applied');

    const versioning = await this.repository.markApplied(id);

    this.logger.info({ id }, 'Versioning marked as applied');

    return versioning;
  }
}
