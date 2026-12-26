import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { ACP_REGISTRY_ID_PATTERN } from '@/server/shared/types/acp-registry-id';
import type { AcpProviderEntity } from '../entities/acp-provider.entity';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';
import { AcpDirectAgentSyncService } from '../services/acp-direct-agent-sync.service';
import { AcpProfileHomeService } from '../services/acp-profile-home.service';

@Injectable()
export class CreateAcpProviderUseCase {
  constructor(
    @InjectPinoLogger(CreateAcpProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpProviderRepository: AcpProviderRepository,
    @Optional() private readonly profileHomeService?: AcpProfileHomeService,
    @Optional() private readonly directAgentSync?: AcpDirectAgentSyncService,
  ) {}

  async execute(initialData: DeepPartial<AcpProviderEntity>): Promise<AcpProviderEntity> {
    let data: DeepPartial<AcpProviderEntity> = initialData;

    if (data.registryId !== undefined && !ACP_REGISTRY_ID_PATTERN.test(data.registryId))
      throw new BadRequestException('Identificador de registry ACP inválido.');
    if (!data.name?.trim()) throw new BadRequestException('Nome e comando do ACP não podem ficar vazios.');
    if (!data.command?.trim()) throw new BadRequestException('Nome e comando do ACP não podem ficar vazios.');
    data = { ...data, ...(data.name !== undefined ? { name: data.name.trim() } : {}), ...(data.command !== undefined ? { command: data.command.trim() } : {}) };

    this.logger.info(`Creating ACP provider with name ${data.name}`);

    let saved = await this.acpProviderRepository.create(data);

    if (this.profileHomeService) {
      const prepared = this.profileHomeService.prepareProfile({
        id: saved.id,
        registryId: saved.registryId,
        command: saved.command,
        profileMode: saved.profileMode ?? 'default',
        managedHomeDir: saved.managedHomeDir,
        sharedHomeDir: saved.sharedHomeDir,
      });
      const mergedEnv = Object.keys(prepared.envData).length > 0 ? { ...prepared.envData, ...(saved.envData ?? {}) } : saved.envData;
      saved = await this.acpProviderRepository.update(saved.id, {
        profileMode: prepared.profileMode,
        managedHomeDir: prepared.managedHomeDir,
        sharedHomeDir: prepared.sharedHomeDir,
        continuationKey: prepared.continuationKey,
        ...(mergedEnv ? { envData: mergedEnv } : {}),
      });
    }

    await this.directAgentSync?.syncForProvider(saved);

    this.logger.info(`ACP provider with id ${saved.id} created`);

    return saved;
  }
}
