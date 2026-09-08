import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { ACP_REGISTRY_ID_PATTERN } from '@/server/shared/types/acp-registry-id';
import type { AcpProviderEntity } from '../entities/acp-provider.entity';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';

@Injectable()
export class CreateAcpProviderUseCase {
  constructor(
    @InjectPinoLogger(CreateAcpProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpProviderRepository: AcpProviderRepository,
  ) {}

  async execute(initialData: DeepPartial<AcpProviderEntity>): Promise<AcpProviderEntity> {
    let data: DeepPartial<AcpProviderEntity> = initialData;

    if (data.registryId !== undefined && !ACP_REGISTRY_ID_PATTERN.test(data.registryId))
      throw new BadRequestException('Identificador de registry ACP inválido.');
    if (!data.name?.trim()) throw new BadRequestException('Nome e comando do ACP não podem ficar vazios.');
    if (!data.command?.trim()) throw new BadRequestException('Nome e comando do ACP não podem ficar vazios.');
    data = { ...data, ...(data.name !== undefined ? { name: data.name.trim() } : {}), ...(data.command !== undefined ? { command: data.command.trim() } : {}) };

    this.logger.info(`Creating ACP provider with name ${data.name}`);

    const saved = await this.acpProviderRepository.create(data);

    this.logger.info(`ACP provider with id ${saved.id} created`);

    return saved;
  }
}
