import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import type { AcpProviderEntity } from '../entities/acp-provider.entity';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';

@Injectable()
export class DeleteAcpProviderUseCase {
  constructor(
    @InjectPinoLogger(DeleteAcpProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpProviderRepository: AcpProviderRepository,
  ) {}

  async execute(id: UUID): Promise<AcpProviderEntity> {
    this.logger.info(`Deleting ACP provider with id ${id}`);

    const deleted = await this.acpProviderRepository.delete(id);

    this.logger.info(`ACP provider with id ${id} deleted`);

    return deleted;
  }
}
