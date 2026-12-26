import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AcpWarmSessionService } from '@/server/lilka/messages/domain/services/acp-warm-session.service';
import type { UUID } from '@/server/shared/types/uuid';
import type { AcpProviderEntity } from '../entities/acp-provider.entity';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';
import { AcpDirectAgentSyncService } from '../services/acp-direct-agent-sync.service';
import { AcpInstallService } from '../services/acp-install.service';
import { AcpProfileHomeService } from '../services/acp-profile-home.service';

@Injectable()
export class DeleteAcpProviderUseCase {
  constructor(
    @InjectPinoLogger(DeleteAcpProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpProviderRepository: AcpProviderRepository,
    private readonly acpInstallService: AcpInstallService,
    private readonly acpWarmSession: AcpWarmSessionService,
    @Optional() private readonly profileHomeService?: AcpProfileHomeService,
    @Optional() private readonly directAgentSync?: AcpDirectAgentSyncService,
  ) {}

  async execute(id: UUID): Promise<AcpProviderEntity> {
    this.logger.info(`Deleting ACP provider with id ${id}`);

    this.acpWarmSession.assertProviderAvailableForDeletion(id);
    const deleted = await this.acpProviderRepository.delete(id, (provider, commit, removeInstall) => {
      this.acpWarmSession.assertProviderAvailableForDeletion(id);
      return provider.registryId && removeInstall ? this.acpInstallService.removeInstallAtomically(provider.registryId, commit) : commit();
    });

    await this.directAgentSync?.removeForProvider(id);
    this.profileHomeService?.cleanupProfile(deleted.managedHomeDir);

    this.logger.info(`ACP provider with id ${id} deleted`);

    return deleted;
  }
}
