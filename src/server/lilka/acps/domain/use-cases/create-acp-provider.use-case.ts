import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import type { AcpProviderEntity } from '../entities/acp-provider.entity';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';

@Injectable()
export class CreateAcpProviderUseCase {
  constructor(
    @InjectPinoLogger(CreateAcpProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpProviderRepository: AcpProviderRepository,
  ) {}

  async execute(data: DeepPartial<AcpProviderEntity>): Promise<AcpProviderEntity> {
    this.logger.info(`Creating ACP provider with name ${data.name}`);

    const saved = await this.acpProviderRepository.create(data);

    this.logger.info(`ACP provider with id ${saved.id} created`);

    return saved;
  }
}
