import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';
import { AcpRegistryService } from '../services/acp-registry.service';
import type { AcpRegistryCatalog } from '../types/acp-registry.types';

@Injectable()
export class QueryAcpRegistryUseCase {
  constructor(
    @InjectPinoLogger(QueryAcpRegistryUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpRegistryService: AcpRegistryService,
    private readonly acpProviderRepository: AcpProviderRepository,
  ) {}

  async execute(): Promise<AcpRegistryCatalog> {
    this.logger.info('Querying ACP registry catalog');

    const providers = await this.acpProviderRepository.findAll();
    const installedRegistryIds = new Map(providers.filter((provider) => provider.registryId).map((provider) => [provider.registryId as string, provider.id]));

    return await this.acpRegistryService.listCatalog(installedRegistryIds);
  }
}
