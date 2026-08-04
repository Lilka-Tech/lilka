import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import type { AcpProviderEntity } from '../entities/acp-provider.entity';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';

@Injectable()
export class UpdateAcpProviderUseCase {
  constructor(
    @InjectPinoLogger(UpdateAcpProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpProviderRepository: AcpProviderRepository,
  ) {}

  async execute(id: UUID, data: DeepPartial<AcpProviderEntity>): Promise<AcpProviderEntity> {
    this.logger.info(`Updating ACP provider with id ${id}`);

    const shouldResetTestStatus = data.command !== undefined || data.args !== undefined || data.envData !== undefined;
    const payload = shouldResetTestStatus
      ? {
          ...data,
          lastTestStatus: null,
          lastTestError: null,
          lastTestedAt: null,
        }
      : data;

    const updated = await this.acpProviderRepository.update(id, payload);

    this.logger.info(`ACP provider with id ${id} updated`);

    return updated;
  }
}
