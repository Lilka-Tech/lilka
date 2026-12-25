// nestjs-doctor-ignore-file performance/no-unused-providers
import { spawn } from 'node:child_process';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';

const ACP_CLI_LOGIN_ARGS: Readonly<Record<string, readonly string[]>> = {
  cursor: ['login'],
  'github-copilot-cli': ['login'],
};

function getAcpLoginArgs(registryId?: string | null): readonly string[] | undefined {
  return registryId ? ACP_CLI_LOGIN_ARGS[registryId.toLowerCase()] : undefined;
}

/**
 * Starts an ACP-native account login. The agent's own CLI owns the browser flow
 * and opens the operating system's default browser, so Lilka never embeds
 * account authentication in a webview. The login argv is curated per registry id;
 * agents without a scriptable login are rejected with a clear message so the
 * caller can skip them.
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
    const loginArgs = getAcpLoginArgs(provider.registryId);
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
