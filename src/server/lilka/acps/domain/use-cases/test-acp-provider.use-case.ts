import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AcpStreamPort } from '@/server/lilka/messages/domain/contracts/acp-stream.port';
import type { UUID } from '@/server/shared/types/uuid';
import type { TestAcpProviderResult } from '../dtos/test-acp-provider-result';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';

@Injectable()
export class TestAcpProviderUseCase {
  constructor(
    @InjectPinoLogger(TestAcpProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpProviderRepository: AcpProviderRepository,
    private readonly acpStream: AcpStreamPort,
  ) {}

  async execute(id: UUID): Promise<TestAcpProviderResult> {
    this.logger.info(`Testing ACP provider ${id}`);

    const provider = await this.acpProviderRepository.findById(id);
    const result = await this.acpStream.discoverOptions({
      acpCommand: provider.command,
      acpArgs: provider.args?.length ? JSON.stringify(provider.args) : null,
      acpEnv: provider.envData ? JSON.stringify(provider.envData) : null,
    });

    const updated = await this.acpProviderRepository.update(provider.id, {
      lastTestStatus: result.ok ? 'ok' : 'error',
      lastTestError: result.ok ? null : (result.error ?? 'Handshake ACP falhou.'),
      lastTestedAt: new Date(),
    });

    return {
      ...result,
      provider: updated,
    };
  }
}
