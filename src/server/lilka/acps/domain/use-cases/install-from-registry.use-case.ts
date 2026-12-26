// nestjs-doctor-ignore-file performance/no-unused-providers
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AcpStreamPort } from '@/server/lilka/messages/domain/contracts/acp-stream.port';
import type { AcpProfileMode, AcpProviderEntity } from '../entities/acp-provider.entity';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';
import { AcpDirectAgentSyncService } from '../services/acp-direct-agent-sync.service';
import { AcpInstallService } from '../services/acp-install.service';
import { AcpProfileHomeService, extractDiscoveredModelsFromConfigOptions } from '../services/acp-profile-home.service';
import { AcpRegistryService } from '../services/acp-registry.service';

export type InstallFromRegistryOptions = {
  reuseInstalled?: boolean;
  createNewInstance?: boolean;
  instanceName?: string;
  profileMode?: AcpProfileMode;
  sharedHomeDir?: string;
};

@Injectable()
export class InstallFromRegistryUseCase {
  constructor(
    @InjectPinoLogger(InstallFromRegistryUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpRegistryService: AcpRegistryService,
    private readonly acpInstallService: AcpInstallService,
    private readonly acpProviderRepository: AcpProviderRepository,
    private readonly acpStream: AcpStreamPort,
    @Optional() private readonly profileHomeService?: AcpProfileHomeService,
    @Optional() private readonly directAgentSync?: AcpDirectAgentSyncService,
  ) {}

  async execute(registryId: string, options: InstallFromRegistryOptions = {}): Promise<AcpProviderEntity> {
    this.logger.info(`Installing ACP provider from registry id ${registryId}`);

    const existing = options.createNewInstance ? null : await this.acpProviderRepository.findByRegistryId(registryId);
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

    let resolvedName = options.instanceName?.trim() || spec.name;
    if (options.createNewInstance && !options.instanceName?.trim()) {
      const all = await this.acpProviderRepository.findAll();
      const sameRegistryCount = all.filter((item) => item.registryId === spec.registryId).length;
      if (sameRegistryCount > 0) {
        resolvedName = `${spec.name} #${sameRegistryCount + 1}`;
      }
    }

    const profileMode: AcpProfileMode = options.profileMode ?? (options.createNewInstance ? 'isolated' : (existing?.profileMode ?? 'default'));

    const payload = {
      name: resolvedName,
      command: spec.command,
      args: spec.args,
      envData: spec.envData,
      registryId: spec.registryId,
      installedVersion: spec.version,
      profileMode,
      ...(options.sharedHomeDir !== undefined ? { sharedHomeDir: options.sharedHomeDir } : {}),
    };

    let provider = existing ? await this.acpProviderRepository.update(existing.id, payload) : await this.acpProviderRepository.create(payload);

    if (this.profileHomeService) {
      const prepared = this.profileHomeService.prepareProfile({
        id: provider.id,
        registryId: provider.registryId,
        command: provider.command,
        profileMode: provider.profileMode ?? 'default',
        managedHomeDir: provider.managedHomeDir,
        sharedHomeDir: provider.sharedHomeDir,
      });
      const mergedEnv = Object.keys(prepared.envData).length > 0 ? { ...prepared.envData, ...(provider.envData ?? {}) } : provider.envData;
      provider = await this.acpProviderRepository.update(provider.id, {
        profileMode: prepared.profileMode,
        managedHomeDir: prepared.managedHomeDir,
        sharedHomeDir: prepared.sharedHomeDir,
        continuationKey: prepared.continuationKey,
        ...(mergedEnv ? { envData: mergedEnv } : {}),
      });
    }

    const tested = await this.testConnection(provider, options.reuseInstalled);
    await this.directAgentSync?.syncForProvider(tested);
    return tested;
  }

  private async testConnection(provider: AcpProviderEntity, onboarding = false): Promise<AcpProviderEntity> {
    const runtimeEnv = this.profileHomeService ? this.profileHomeService.resolveRuntimeEnv(provider) : (provider.envData ?? {});
    const testResult = await this.acpStream.discoverOptions({
      acpCommand: provider.command,
      acpArgs: provider.args?.length ? JSON.stringify(provider.args) : null,
      acpEnv: Object.keys(runtimeEnv).length > 0 ? JSON.stringify(runtimeEnv) : null,
      // Human login is not a connectivity probe. Keep browser callbacks alive while
      // the user signs into several accounts; initialize/session probes remain bounded.
      ...(onboarding ? { authenticationTimeoutMs: 10 * 60_000 } : {}),
    });

    const discoveredModels = testResult.ok ? extractDiscoveredModelsFromConfigOptions(testResult.configOptions) : undefined;

    const tested = await this.acpProviderRepository.update(provider.id, {
      lastTestStatus: testResult.ok ? 'ok' : 'error',
      lastTestError: testResult.ok ? null : (testResult.error ?? 'Handshake ACP falhou.'),
      lastTestedAt: new Date(),
      ...(testResult.ok
        ? {
            discoveredModels,
            discoveredConfigOptions: testResult.configOptions as unknown as Array<Record<string, unknown>>,
            modelsDiscoveredAt: new Date(),
          }
        : {}),
    });

    this.logger.info(`ACP provider ${tested.id} tested for registry ${provider.registryId}`);

    return tested;
  }
}
