// nestjs-doctor-ignore-file performance/no-unused-providers
import { spawn } from 'node:child_process';
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';
import { AcpAccountAuthService, type AcpLoginOptions } from '../services/acp-account-auth.service';
import { AcpProfileHomeService } from '../services/acp-profile-home.service';

/**
 * Starts an ACP-native account login inside the provider's isolated profile
 * directory (e.g. `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `XDG_DATA_HOME`,
 * `COPILOT_HOME`, `HOME`). The harness CLI owns the browser flow and opens the
 * operating system's default browser; ACP server flags (`acp`, `--acp`) are
 * stripped and wrapper binaries (`claude-agent-acp`, `codex-acp`) map to their
 * companion auth CLIs (`claude auth login`, `codex login`).
 */
@Injectable()
export class LoginAcpProviderUseCase {
  constructor(
    @InjectPinoLogger(LoginAcpProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpProviderRepository: AcpProviderRepository,
    @Optional() private readonly profileHomeService?: AcpProfileHomeService,
    @Optional() private readonly accountAuthService?: AcpAccountAuthService,
  ) {}

  async execute(id: UUID, options?: AcpLoginOptions): Promise<{ started: true }> {
    const provider = await this.acpProviderRepository.findById(id);
    const authService = this.accountAuthService ?? new AcpAccountAuthService(this.logger, this.acpProviderRepository, this.profileHomeService);
    const spec = authService.resolveLoginCommand(provider, options);
    if (!spec) {
      throw new Error(`O provedor ACP "${provider.name}" não oferece login pelo Console.`);
    }

    await new Promise<void>((resolve, reject) => {
      const child = spawn(spec.command, spec.args, {
        detached: true,
        stdio: 'ignore',
        env: { ...process.env, ...spec.env },
      });
      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    });

    this.logger.info(`Started external login for ACP provider ${provider.id} (${provider.registryId ?? spec.command})`);
    return { started: true };
  }
}
