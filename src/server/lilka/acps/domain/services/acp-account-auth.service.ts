import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import type { AcpProfileMode, AcpProviderEntity } from '../entities/acp-provider.entity';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';
import { AcpProfileHomeService, getHarnessAccountStrategy, type HarnessKind } from './acp-profile-home.service';

export type AcpLoginOptions = {
  email?: string;
  authMethod?: 'claudeai' | 'console' | 'sso';
};

export type AcpCliCommandSpec = {
  command: string;
  args: string[];
  env: Record<string, string>;
};

export type AcpAuthStatusResult = {
  loggedIn: boolean;
  authLabel: string | null;
  method: string | null;
  harnessKind: HarnessKind;
  profileMode: AcpProfileMode;
  envVarSummary: string;
  managedHomeDir: string | null;
  supportsIsolatedAccounts: boolean;
  supportsAuthOverlay: boolean;
  supportsCliLogin: boolean;
  supportsCliLogout: boolean;
  supportsAuthStatusCheck: boolean;
  caveat?: string;
  details?: string;
};

const ACP_SERVER_FLAGS = new Set(['acp', '--acp', '--process-per-session', '--stdio']);
const CLI_PROBE_TIMEOUT_MS = 8_000;

/**
 * Strips ACP server flags (`acp`, `--acp`, `--process-per-session`, `--stdio`)
 * from `provider.args` so companion CLI subcommands (`login`, `logout`, `auth status`)
 * target the harness CLI itself rather than its ACP server subcommand.
 */
export function stripAcpServerArgs(args?: readonly string[] | null): string[] {
  if (!args?.length) return [];
  return args.filter((arg) => !ACP_SERVER_FLAGS.has(arg.trim().toLowerCase()));
}

function isWrapperBinary(command: string, token: string): boolean {
  const lower = command.toLowerCase();
  return lower.includes(token);
}

/**
 * Manages multi-account CLI login, logout, and read-only authentication status
 * across ACP harnesses (`claude-acp`, `codex-acp`, `opencode`, `antigravity-acp`,
 * `github-copilot-cli`, `cursor`, `gemini`, `kiro`) using each harness's official
 * profile-isolation env vars (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `XDG_DATA_HOME`,
 * `COPILOT_HOME`, `GEMINI_CLI_HOME`, `HOME`).
 */
@Injectable()
export class AcpAccountAuthService {
  constructor(
    @InjectPinoLogger(AcpAccountAuthService.name)
    private readonly logger: PinoLogger,
    private readonly acpProviderRepository: AcpProviderRepository,
    @Optional() private readonly profileHomeService?: AcpProfileHomeService,
  ) {}

  resolveLoginCommand(
    provider: Pick<AcpProviderEntity, 'id' | 'name' | 'command' | 'args' | 'registryId' | 'profileMode' | 'managedHomeDir' | 'sharedHomeDir' | 'envData'>,
    options?: AcpLoginOptions,
  ): AcpCliCommandSpec | null {
    const strategy = getHarnessAccountStrategy(provider.registryId, provider.command);
    if (!strategy.supportsCliLogin) return null;

    const env = this.resolveRuntimeEnv(provider);
    const baseArgs = stripAcpServerArgs(provider.args);

    switch (strategy.harnessKind) {
      case 'claude': {
        const command = isWrapperBinary(provider.command, 'claude-agent-acp') || provider.command === 'npx' ? 'claude' : provider.command;
        const args = ['auth', 'login'];
        if (options?.authMethod === 'console') args.push('--console');
        else if (options?.authMethod === 'sso') args.push('--sso');
        else if (options?.authMethod === 'claudeai') args.push('--claudeai');
        if (options?.email?.trim()) args.push('--email', options.email.trim());
        return { command, args, env };
      }
      case 'codex': {
        const command = isWrapperBinary(provider.command, 'codex-acp') || provider.command === 'npx' ? 'codex' : provider.command;
        return { command, args: ['login'], env };
      }
      case 'opencode':
        return { command: provider.command, args: [...baseArgs, 'auth', 'login'], env };
      case 'antigravity':
        return { command: provider.command, args: [...baseArgs, 'login'], env };
      case 'cursor':
        return { command: provider.command, args: [...baseArgs, 'login'], env };
      case 'copilot':
        return { command: provider.command, args: [...baseArgs, 'login'], env };
      case 'kiro':
        return { command: provider.command, args: [...baseArgs, 'login'], env };
      default:
        return null;
    }
  }

  resolveLogoutCommand(
    provider: Pick<AcpProviderEntity, 'id' | 'name' | 'command' | 'args' | 'registryId' | 'profileMode' | 'managedHomeDir' | 'sharedHomeDir' | 'envData'>,
  ): AcpCliCommandSpec | null {
    const strategy = getHarnessAccountStrategy(provider.registryId, provider.command);
    if (!strategy.supportsCliLogout) return null;

    const env = this.resolveRuntimeEnv(provider);
    const baseArgs = stripAcpServerArgs(provider.args);

    switch (strategy.harnessKind) {
      case 'claude': {
        const command = isWrapperBinary(provider.command, 'claude-agent-acp') || provider.command === 'npx' ? 'claude' : provider.command;
        return { command, args: ['auth', 'logout'], env };
      }
      case 'codex': {
        const command = isWrapperBinary(provider.command, 'codex-acp') || provider.command === 'npx' ? 'codex' : provider.command;
        return { command, args: ['logout'], env };
      }
      case 'opencode':
        return { command: provider.command, args: [...baseArgs, 'auth', 'logout'], env };
      case 'antigravity':
      case 'cursor':
      case 'copilot':
      case 'kiro':
        return { command: provider.command, args: [...baseArgs, 'logout'], env };
      default:
        return null;
    }
  }

  async logout(id: UUID): Promise<{ loggedOut: true }> {
    const provider = await this.acpProviderRepository.findById(id);
    const spec = this.resolveLogoutCommand(provider);
    if (!spec) {
      throw new Error(`O provedor ACP "${provider.name}" não oferece logout pelo Console.`);
    }

    const result = spawnSync(spec.command, spec.args, {
      env: { ...process.env, ...spec.env },
      encoding: 'utf8',
      timeout: CLI_PROBE_TIMEOUT_MS,
    });
    if (result.error) {
      throw new Error(`Falha ao executar logout de "${provider.name}": ${result.error.message}`);
    }
    if (result.status !== 0 && result.status !== null) {
      const stderr = (result.stderr || result.stdout || '').trim().slice(0, 300);
      this.logger.warn(`ACP logout exited with status ${result.status} for ${provider.id}: ${stderr}`);
    }
    return { loggedOut: true };
  }

  async checkAuthStatus(id: UUID): Promise<AcpAuthStatusResult> {
    const provider = await this.acpProviderRepository.findById(id);
    const status = this.inspectProviderAuthStatus(provider);
    if (status.loggedIn && status.authLabel && !provider.authLabel?.trim()) {
      await this.acpProviderRepository.update(provider.id, { authLabel: status.authLabel }).catch(() => undefined);
    }
    return status;
  }

  inspectProviderAuthStatus(
    provider: Pick<
      AcpProviderEntity,
      'id' | 'name' | 'command' | 'args' | 'registryId' | 'profileMode' | 'managedHomeDir' | 'sharedHomeDir' | 'envData' | 'authLabel'
    >,
  ): AcpAuthStatusResult {
    const strategy = getHarnessAccountStrategy(provider.registryId, provider.command);
    const runtimeEnv = this.resolveRuntimeEnv(provider);
    const base: AcpAuthStatusResult = {
      loggedIn: false,
      authLabel: provider.authLabel?.trim() || null,
      method: null,
      harnessKind: strategy.harnessKind,
      profileMode: provider.profileMode ?? 'default',
      envVarSummary: strategy.envVarSummary,
      managedHomeDir: provider.managedHomeDir ?? null,
      supportsIsolatedAccounts: strategy.supportsIsolatedAccounts,
      supportsAuthOverlay: strategy.supportsAuthOverlay,
      supportsCliLogin: strategy.supportsCliLogin,
      supportsCliLogout: strategy.supportsCliLogout,
      supportsAuthStatusCheck: strategy.supportsAuthStatusCheck,
      ...(strategy.caveat ? { caveat: strategy.caveat } : {}),
    };

    if (!strategy.supportsAuthStatusCheck) return base;

    switch (strategy.harnessKind) {
      case 'claude':
        return this.checkClaudeStatus(provider, runtimeEnv, base);
      case 'codex':
        return this.checkCodexStatus(runtimeEnv, base);
      case 'opencode':
        return this.checkOpenCodeStatus(provider, runtimeEnv, base);
      case 'antigravity':
        return this.checkAntigravityStatus(provider, runtimeEnv, base);
      case 'cursor':
        return this.checkCursorStatus(provider, runtimeEnv, base);
      case 'copilot':
        return this.checkCopilotStatus(runtimeEnv, base);
      case 'gemini':
        return this.checkGeminiStatus(runtimeEnv, base);
      case 'kiro':
        return this.checkKiroStatus(provider, runtimeEnv, base);
      default:
        return base;
    }
  }

  private resolveRuntimeEnv(
    provider: Pick<AcpProviderEntity, 'id' | 'registryId' | 'command' | 'profileMode' | 'managedHomeDir' | 'sharedHomeDir' | 'envData'>,
  ): Record<string, string> {
    return this.profileHomeService ? this.profileHomeService.resolveRuntimeEnv(provider) : { ...(provider.envData ?? {}) };
  }

  private checkClaudeStatus(provider: Pick<AcpProviderEntity, 'command'>, runtimeEnv: Record<string, string>, base: AcpAuthStatusResult): AcpAuthStatusResult {
    if (runtimeEnv.ANTHROPIC_API_KEY?.trim() || runtimeEnv.CLAUDE_CODE_OAUTH_TOKEN?.trim()) {
      return {
        ...base,
        loggedIn: true,
        method: runtimeEnv.CLAUDE_CODE_OAUTH_TOKEN ? 'oauth_token' : 'api_key',
      };
    }
    const command = isWrapperBinary(provider.command, 'claude-agent-acp') || provider.command === 'npx' ? 'claude' : provider.command;
    const probe = spawnSync(command, ['auth', 'status', '--json'], {
      env: { ...process.env, ...runtimeEnv },
      encoding: 'utf8',
      timeout: CLI_PROBE_TIMEOUT_MS,
    });
    if (probe.error) {
      return { ...base, details: `CLI "${command}" indisponível (${probe.error.message}).` };
    }
    try {
      const parsed = JSON.parse((probe.stdout ?? '').trim()) as {
        loggedIn?: boolean;
        authMethod?: string | null;
        email?: string | null;
        orgName?: string | null;
        subscriptionType?: string | null;
      };
      const detectedLabel = [parsed.email, parsed.orgName, parsed.subscriptionType].filter((item): item is string => Boolean(item?.trim())).join(' · ') || null;
      return {
        ...base,
        loggedIn: Boolean(parsed.loggedIn),
        method: parsed.authMethod && parsed.authMethod !== 'none' ? parsed.authMethod : null,
        authLabel: base.authLabel ?? detectedLabel,
      };
    } catch {
      return { ...base, loggedIn: probe.status === 0 };
    }
  }

  private checkCodexStatus(runtimeEnv: Record<string, string>, base: AcpAuthStatusResult): AcpAuthStatusResult {
    if (runtimeEnv.OPENAI_API_KEY?.trim()) {
      return { ...base, loggedIn: true, method: 'api_key' };
    }
    const codexHome = runtimeEnv.CODEX_HOME?.trim() || join(homedir(), '.codex');
    const authFile = join(codexHome, 'auth.json');
    if (existsSync(authFile)) {
      return { ...base, loggedIn: true, method: 'oauth_profile' };
    }
    const probe = spawnSync('codex', ['login', 'status'], {
      env: { ...process.env, ...runtimeEnv },
      encoding: 'utf8',
      timeout: CLI_PROBE_TIMEOUT_MS,
    });
    if (!probe.error && probe.status === 0) {
      return { ...base, loggedIn: true, method: 'cli_login' };
    }
    return base;
  }

  private checkOpenCodeStatus(
    provider: Pick<AcpProviderEntity, 'command' | 'args'>,
    runtimeEnv: Record<string, string>,
    base: AcpAuthStatusResult,
  ): AcpAuthStatusResult {
    const baseArgs = stripAcpServerArgs(provider.args);
    const probe = spawnSync(provider.command, [...baseArgs, 'auth', 'list', '--format', 'json'], {
      env: { ...process.env, ...runtimeEnv },
      encoding: 'utf8',
      timeout: CLI_PROBE_TIMEOUT_MS,
    });
    if (!probe.error && probe.stdout) {
      try {
        const trimmed = probe.stdout.trim();
        const jsonStart = trimmed.indexOf('[');
        const parsed = jsonStart >= 0 ? (JSON.parse(trimmed.slice(jsonStart)) as Array<{ provider?: string; label?: string; id?: string }>) : [];
        if (Array.isArray(parsed) && parsed.length > 0) {
          const summary = parsed
            .slice(0, 3)
            .map((entry) => entry.label || entry.provider || entry.id)
            .filter(Boolean)
            .join(', ');
          return {
            ...base,
            loggedIn: true,
            method: 'opencode_auth',
            authLabel: base.authLabel ?? (summary || `${parsed.length} conta(s)`),
          };
        }
      } catch {
        // Fall back to file presence check below.
      }
    }
    const dataRoot = runtimeEnv.XDG_DATA_HOME?.trim() || join(homedir(), '.local', 'share');
    if (existsSync(join(dataRoot, 'opencode', 'auth.json'))) {
      return { ...base, loggedIn: true, method: 'auth_file' };
    }
    return base;
  }

  private checkAntigravityStatus(
    provider: Pick<AcpProviderEntity, 'command' | 'args'>,
    runtimeEnv: Record<string, string>,
    base: AcpAuthStatusResult,
  ): AcpAuthStatusResult {
    const baseArgs = stripAcpServerArgs(provider.args);
    const probe = spawnSync(provider.command, [...baseArgs, 'login', '--status'], {
      env: { ...process.env, ...runtimeEnv },
      encoding: 'utf8',
      timeout: CLI_PROBE_TIMEOUT_MS,
    });
    if (probe.error) {
      return { ...base, details: `CLI indisponível (${probe.error.message}).` };
    }
    const combined = `${probe.stdout ?? ''}\n${probe.stderr ?? ''}`.trim();
    const emailMatch = combined.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? null;
    return {
      ...base,
      loggedIn: probe.status === 0,
      method: probe.status === 0 ? 'google_oauth' : null,
      authLabel: base.authLabel ?? emailMatch,
    };
  }

  private checkCursorStatus(
    provider: Pick<AcpProviderEntity, 'command' | 'args'>,
    runtimeEnv: Record<string, string>,
    base: AcpAuthStatusResult,
  ): AcpAuthStatusResult {
    if (runtimeEnv.CURSOR_API_KEY?.trim()) {
      return { ...base, loggedIn: true, method: 'api_key' };
    }
    const baseArgs = stripAcpServerArgs(provider.args);
    const probe = spawnSync(provider.command, [...baseArgs, 'status'], {
      env: { ...process.env, ...runtimeEnv },
      encoding: 'utf8',
      timeout: CLI_PROBE_TIMEOUT_MS,
    });
    if (probe.error) return base;
    const output = `${probe.stdout ?? ''}\n${probe.stderr ?? ''}`.trim();
    const notLoggedIn = /not logged in/i.test(output);
    const emailMatch = output.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? null;
    return {
      ...base,
      loggedIn: probe.status === 0 && !notLoggedIn,
      method: probe.status === 0 && !notLoggedIn ? 'cursor_login' : null,
      authLabel: base.authLabel ?? emailMatch,
    };
  }

  private checkCopilotStatus(runtimeEnv: Record<string, string>, base: AcpAuthStatusResult): AcpAuthStatusResult {
    if (runtimeEnv.GITHUB_TOKEN?.trim() || runtimeEnv.GH_TOKEN?.trim()) {
      return { ...base, loggedIn: true, method: 'token' };
    }
    const copilotHome = runtimeEnv.COPILOT_HOME?.trim() || join(homedir(), '.copilot');
    if (existsSync(join(copilotHome, 'config.json')) || existsSync(join(copilotHome, 'hosts.json'))) {
      return { ...base, loggedIn: true, method: 'copilot_profile' };
    }
    return base;
  }

  private checkGeminiStatus(runtimeEnv: Record<string, string>, base: AcpAuthStatusResult): AcpAuthStatusResult {
    if (runtimeEnv.GEMINI_API_KEY?.trim() || runtimeEnv.GOOGLE_API_KEY?.trim()) {
      return { ...base, loggedIn: true, method: 'api_key' };
    }
    const geminiRoot = runtimeEnv.GEMINI_CLI_HOME?.trim() || runtimeEnv.HOME?.trim() || homedir();
    if (existsSync(join(geminiRoot, '.gemini', 'oauth_creds.json'))) {
      return { ...base, loggedIn: true, method: 'google_oauth' };
    }
    return base;
  }

  private checkKiroStatus(
    provider: Pick<AcpProviderEntity, 'command' | 'args'>,
    runtimeEnv: Record<string, string>,
    base: AcpAuthStatusResult,
  ): AcpAuthStatusResult {
    if (runtimeEnv.KIRO_API_KEY?.trim()) {
      return { ...base, loggedIn: true, method: 'api_key' };
    }
    const baseArgs = stripAcpServerArgs(provider.args);
    const probe = spawnSync(provider.command, [...baseArgs, 'whoami'], {
      env: { ...process.env, ...runtimeEnv },
      encoding: 'utf8',
      timeout: CLI_PROBE_TIMEOUT_MS,
    });
    if (probe.error) return base;
    const output = (probe.stdout ?? '').trim();
    const emailMatch = output.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? null;
    return {
      ...base,
      loggedIn: probe.status === 0 && output.length > 0 && !/not logged in/i.test(output),
      method: probe.status === 0 ? 'kiro_login' : null,
      authLabel: base.authLabel ?? emailMatch,
    };
  }
}
