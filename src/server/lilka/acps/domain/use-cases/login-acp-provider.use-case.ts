import { spawn } from 'node:child_process';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';

/**
 * Starts an ACP-native account login. Cursor owns the browser flow itself and
 * opens the operating system's default browser, so Lilka never embeds account
 * authentication in a webview.
 */
@Injectable()
export class LoginAcpProviderUseCase {
  constructor(
    @InjectPinoLogger(LoginAcpProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpProviderRepository: AcpProviderRepository,
  ) {}

  async execute(id: UUID): Promise<{ started: true }> {
    const provider = await this.acpProviderRepository.findById(id);
    if (provider.registryId !== 'cursor') {
      throw new Error(`O provedor ACP "${provider.name}" não oferece login pelo Console.`);
    }

    await new Promise<void>((resolve, reject) => {
      const child = spawn(provider.command, ['login'], {
        detached: true,
        stdio: 'ignore',
        env: { ...process.env, ...(provider.envData ?? {}) },
      });
      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    });

    this.logger.info(`Started external Cursor login for ACP provider ${provider.id}`);
    return { started: true };
  }
}
