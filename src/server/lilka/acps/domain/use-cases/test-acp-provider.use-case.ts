import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AcpStreamPort } from '@/server/lilka/messages/domain/contracts/acp-stream.port';
import type { UUID } from '@/server/shared/types/uuid';
import type { TestAcpProviderResult } from '../dtos/test-acp-provider-result';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';
import { AcpProfileHomeService, extractDiscoveredModelsFromConfigOptions } from '../services/acp-profile-home.service';

@Injectable()
export class TestAcpProviderUseCase {
  constructor(
    @InjectPinoLogger(TestAcpProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpProviderRepository: AcpProviderRepository,
    private readonly acpStream: AcpStreamPort,
    @Optional() private readonly profileHomeService?: AcpProfileHomeService,
  ) {}

  async execute(id: UUID): Promise<TestAcpProviderResult> {
    this.logger.info(`Testing ACP provider ${id}`);

    const provider = await this.acpProviderRepository.findById(id);
    const runtimeEnv = this.profileHomeService ? this.profileHomeService.resolveRuntimeEnv(provider) : (provider.envData ?? {});
    const result = await this.acpStream.discoverOptions({
      acpCommand: provider.command,
      acpArgs: provider.args?.length ? JSON.stringify(provider.args) : null,
      acpEnv: Object.keys(runtimeEnv).length > 0 ? JSON.stringify(runtimeEnv) : null,
    });

    const discoveredModels = result.ok ? extractDiscoveredModelsFromConfigOptions(result.configOptions) : undefined;

    const updated = await this.acpProviderRepository.update(provider.id, {
      lastTestStatus: result.ok ? 'ok' : 'error',
      lastTestError: result.ok ? null : (result.error ?? 'Handshake ACP falhou.'),
      lastTestedAt: new Date(),
      ...(result.ok
        ? {
            discoveredModels,
            discoveredConfigOptions: result.configOptions as unknown as Array<Record<string, unknown>>,
            modelsDiscoveredAt: new Date(),
          }
        : {}),
    });

    return {
      ...result,
      provider: updated,
    };
  }
}
