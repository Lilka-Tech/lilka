// nestjs-doctor-ignore-file performance/no-unused-providers
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AcpStreamPort } from '@/server/lilka/messages/domain/contracts/acp-stream.port';
import type { AcpProviderEntity } from '../entities/acp-provider.entity';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';
import { AcpInstallService } from '../services/acp-install.service';
import { AcpRegistryService } from '../services/acp-registry.service';

@Injectable()
export class InstallFromRegistryUseCase {
  constructor(
    @InjectPinoLogger(InstallFromRegistryUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpRegistryService: AcpRegistryService,
    private readonly acpInstallService: AcpInstallService,
    private readonly acpProviderRepository: AcpProviderRepository,
    private readonly acpStream: AcpStreamPort,
  ) {}

  async execute(registryId: string, options: { reuseInstalled?: boolean } = {}): Promise<AcpProviderEntity> {
    this.logger.info(`Installing ACP provider from registry id ${registryId}`);

    const existing = await this.acpProviderRepository.findByRegistryId(registryId);
    if (existing && options.reuseInstalled) return this.testConnection(existing, true);

    let spec = await this.acpRegistryService.resolveInstallSpec(registryId);

    if (spec.distributionType === 'binary') {
      const agent = await this.acpRegistryService.findRegistryAgent(registryId);
      if (!agent || !('distribution' in agent) || !agent.distribution?.binary) {
        throw new Error(`Agente "${registryId}" não possui distribuição binária.`);
      }
      const platformSpec = this.acpRegistryService.getBinaryPlatformSpec(registryId, agent);
      const installed = await this.acpInstallService.installBinary(registryId, platformSpec);
      spec = {
        ...spec,
        command: installed.command,
        args: installed.args,
        envData: installed.envData,
      };
    }

    const payload = {
      name: spec.name,
      command: spec.command,
      args: spec.args,
      envData: spec.envData,
      registryId: spec.registryId,
      installedVersion: spec.version,
    };

    const provider = existing ? await this.acpProviderRepository.update(existing.id, payload) : await this.acpProviderRepository.create(payload);

    return this.testConnection(provider, options.reuseInstalled);
  }

  private async testConnection(provider: AcpProviderEntity, onboarding = false): Promise<AcpProviderEntity> {
    const testResult = await this.acpStream.discoverOptions({
      acpCommand: provider.command,
      acpArgs: provider.args?.length ? JSON.stringify(provider.args) : null,
      acpEnv: provider.envData ? JSON.stringify(provider.envData) : null,
      // Human login is not a connectivity probe. Keep browser callbacks alive while
      // the user signs into several accounts; initialize/session probes remain bounded.
      ...(onboarding ? { authenticationTimeoutMs: 10 * 60_000 } : {}),
    });

    const tested = await this.acpProviderRepository.update(provider.id, {
      lastTestStatus: testResult.ok ? 'ok' : 'error',
      lastTestError: testResult.ok ? null : (testResult.error ?? 'Handshake ACP falhou.'),
      lastTestedAt: new Date(),
    });

    this.logger.info(`ACP provider ${tested.id} tested for registry ${provider.registryId}`);

    return tested;
  }
}
