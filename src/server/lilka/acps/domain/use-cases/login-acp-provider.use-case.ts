import { spawn } from 'node:child_process';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { getFreeAcpLoginArgs } from '@/server/lilka/providers/domain/services/free-provider-allowlist.config';
import type { UUID } from '@/server/shared/types/uuid';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';

/**
 * Starts an ACP-native account login. The agent's own CLI owns the browser flow
 * and opens the operating system's default browser, so Lilka never embeds
 * account authentication in a webview. The login argv is curated per registry id
 * (see FREE_ACP_LOGIN_ARGS); agents without a scriptable login are rejected with
 * a clear message so the caller can skip them.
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
    const loginArgs = getFreeAcpLoginArgs(provider.registryId);
    if (!loginArgs) {
      throw new Error(`O provedor ACP "${provider.name}" não oferece login pelo Console.`);
    }

    await new Promise<void>((resolve, reject) => {
      // Prepend the install args so npx-based agents resolve the right package,
      // e.g. `npx -y @github/copilot login` rather than `npx login`.
      const child = spawn(provider.command, [...(provider.args ?? []), ...loginArgs], {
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

    this.logger.info(`Started external login for ACP provider ${provider.id} (${provider.registryId})`);
    return { started: true };
  }
}
