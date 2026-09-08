import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { ACP_REGISTRY_ID_PATTERN } from '@/server/shared/types/acp-registry-id';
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

  async execute(id: UUID, initialData: DeepPartial<AcpProviderEntity>): Promise<AcpProviderEntity> {
    let data: DeepPartial<AcpProviderEntity> = initialData;

    if (data.registryId !== undefined && !ACP_REGISTRY_ID_PATTERN.test(data.registryId))
      throw new BadRequestException('Identificador de registry ACP inválido.');
    if (data.name !== undefined && !data.name.trim()) throw new BadRequestException('Nome e comando do ACP não podem ficar vazios.');
    if (data.command !== undefined && !data.command.trim()) throw new BadRequestException('Nome e comando do ACP não podem ficar vazios.');
    data = { ...data, ...(data.name !== undefined ? { name: data.name.trim() } : {}), ...(data.command !== undefined ? { command: data.command.trim() } : {}) };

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
