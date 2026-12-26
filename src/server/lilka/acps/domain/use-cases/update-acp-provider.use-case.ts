import { BadRequestException, ConflictException, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { AcpStreamPort } from '@/server/lilka/messages/domain/contracts/acp-stream.port';
import { ACP_REGISTRY_ID_PATTERN } from '@/server/shared/types/acp-registry-id';
import type { UUID } from '@/server/shared/types/uuid';
import type { AcpProviderEntity } from '../entities/acp-provider.entity';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';
import { AcpDirectAgentSyncService } from '../services/acp-direct-agent-sync.service';
import { AcpProfileHomeService, extractDiscoveredModelsFromConfigOptions } from '../services/acp-profile-home.service';

@Injectable()
export class UpdateAcpProviderUseCase {
  private readonly edits = new Map<string, symbol>();
  constructor(
    @InjectPinoLogger(UpdateAcpProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpProviderRepository: AcpProviderRepository,
    private readonly acpStream: AcpStreamPort,
    @Optional() private readonly profileHomeService?: AcpProfileHomeService,
    @Optional() private readonly directAgentSync?: AcpDirectAgentSyncService,
  ) {}

  async execute(id: UUID, initialData: DeepPartial<AcpProviderEntity> & { preserveEnvKeys?: string[] }): Promise<AcpProviderEntity> {
    const { preserveEnvKeys, ...changes } = initialData;
    let data: DeepPartial<AcpProviderEntity> = changes;

    if (data.registryId !== undefined && !ACP_REGISTRY_ID_PATTERN.test(data.registryId))
      throw new BadRequestException('Identificador de registry ACP inválido.');
    if (data.name !== undefined && !data.name.trim()) throw new BadRequestException('Nome e comando do ACP não podem ficar vazios.');
    if (data.command !== undefined && !data.command.trim()) throw new BadRequestException('Nome e comando do ACP não podem ficar vazios.');
    data = { ...data, ...(data.name !== undefined ? { name: data.name.trim() } : {}), ...(data.command !== undefined ? { command: data.command.trim() } : {}) };

    this.logger.info(`Updating ACP provider with id ${id}`);

    const shouldResetTestStatus =
      data.command !== undefined ||
      data.args !== undefined ||
      data.envData !== undefined ||
      preserveEnvKeys !== undefined ||
      data.profileMode !== undefined ||
      data.sharedHomeDir !== undefined;
    const revision = Symbol(id);
    const original = await this.acpProviderRepository.findById(id);
    if (preserveEnvKeys !== undefined) {
      if (preserveEnvKeys.some((key) => !Object.hasOwn(original.envData ?? {}, key)))
        throw new BadRequestException('A preserved ACP environment key no longer exists. Reload before saving.');
      data = { ...data, envData: { ...Object.fromEntries(preserveEnvKeys.map((key) => [key, original.envData![key]])), ...(data.envData ?? {}) } };
    }
    if (this.profileHomeService && (data.profileMode !== undefined || data.sharedHomeDir !== undefined)) {
      const prepared = this.profileHomeService.prepareProfile({
        id: original.id,
        registryId: data.registryId ?? original.registryId,
        command: data.command ?? original.command,
        profileMode: data.profileMode ?? original.profileMode ?? 'default',
        managedHomeDir: original.managedHomeDir,
        sharedHomeDir: data.sharedHomeDir !== undefined ? data.sharedHomeDir : original.sharedHomeDir,
      });
      data = {
        ...data,
        profileMode: prepared.profileMode,
        managedHomeDir: prepared.managedHomeDir,
        sharedHomeDir: prepared.sharedHomeDir,
        continuationKey: prepared.continuationKey,
        ...(Object.keys(prepared.envData).length > 0 ? { envData: { ...prepared.envData, ...(data.envData ?? original.envData ?? {}) } } : {}),
      };
    }
    this.edits.set(id, revision);
    let updated: AcpProviderEntity;
    let discoveredPatch: Partial<AcpProviderEntity> = {};
    try {
      if (shouldResetTestStatus) {
        const candidate = { ...original, ...data };
        const controller = new AbortController();
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          const result = await Promise.race([
            this.acpStream.discoverOptions({
              allowAuthentication: false,
              abortSignal: controller.signal,
              authenticationTimeoutMs: 20_000,
              acpCommand: candidate.command!,
              acpArgs: candidate.args?.length ? JSON.stringify(candidate.args) : null,
              acpEnv: candidate.envData ? JSON.stringify(candidate.envData) : null,
            }),
            new Promise<never>((_, reject) => {
              timeout = setTimeout(() => {
                controller.abort();
                reject(new Error('ACP candidate timeout'));
              }, 20_000);
            }),
          ]);
          if (!result.ok) throw new Error('ACP candidate rejected');
          discoveredPatch = {
            discoveredModels: extractDiscoveredModelsFromConfigOptions(result.configOptions),
            discoveredConfigOptions: result.configOptions as unknown as Array<Record<string, unknown>>,
            modelsDiscoveredAt: new Date(),
          };
        } catch {
          throw new BadRequestException('A nova conexão ACP não foi validada. A configuração anterior foi preservada.');
        } finally {
          clearTimeout(timeout);
          controller.abort();
        }
      }
      const current = await this.acpProviderRepository.findById(id);
      if (
        this.edits.get(id) !== revision ||
        JSON.stringify([current.command, current.args, current.envData, current.updatedAt]) !==
          JSON.stringify([original.command, original.args, original.envData, original.updatedAt])
      ) {
        throw new ConflictException('A conexão ACP mudou durante a validação. Reabra a configuração.');
      }
      updated = await this.acpProviderRepository.updateIfUnchanged(id, original, {
        ...data,
        ...(shouldResetTestStatus ? { lastTestStatus: 'ok' as const, lastTestError: null, lastTestedAt: new Date(), ...discoveredPatch } : {}),
      });
    } finally {
      if (this.edits.get(id) === revision) this.edits.delete(id);
    }

    await this.directAgentSync?.syncForProvider(updated);

    this.logger.info(`ACP provider with id ${id} updated`);

    return updated;
  }
}
