import { existsSync, lstatSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { AcpConfigOption } from '@/server/lilka/messages/domain/contracts/acp-stream.port';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import type { AcpDiscoveredModel, AcpProfileMode, AcpProviderEntity } from '../entities/acp-provider.entity';

const CODEX_OVERLAY_SHARED_ENTRIES = [
  'config.toml',
  'sessions',
  'skills',
  'history.jsonl',
  'mcp-oauth-locks',
  'thread-writer-locks',
  '.sqlite-maintenance.lock',
  '.tmp',
] as const;

export type HarnessKind = 'codex' | 'claude' | 'opencode' | 'antigravity' | 'copilot' | 'cursor' | 'gemini' | 'kiro' | 'generic';

export type HarnessAccountStrategy = {
  harnessKind: HarnessKind;
  envVarSummary: string;
  supportsIsolatedAccounts: boolean;
  supportsAuthOverlay: boolean;
  supportsCliLogin: boolean;
  supportsCliLogout: boolean;
  supportsAuthStatusCheck: boolean;
  caveat?: string;
};

export type PreparedAcpProfile = {
  profileMode: AcpProfileMode;
  managedHomeDir: string | null;
  sharedHomeDir: string | null;
  continuationKey: string;
  envData: Record<string, string>;
};

export function extractDiscoveredModelsFromConfigOptions(configOptions?: readonly AcpConfigOption[] | null): AcpDiscoveredModel[] {
  if (!Array.isArray(configOptions) || configOptions.length === 0) return [];
  const seen = new Set<string>();
  const models: AcpDiscoveredModel[] = [];
  for (const option of configOptions) {
    const isModelOption = option.category?.toLowerCase() === 'model' || option.id.toLowerCase() === 'model';
    if (!isModelOption || !Array.isArray(option.options)) continue;
    for (const choice of option.options) {
      const slug = choice.value?.trim();
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      models.push({
        slug,
        name: choice.name?.trim() || slug,
        optionId: option.id,
      });
    }
  }
  return models;
}

export function classifyHarnessKind(registryId?: string | null, command?: string | null): HarnessKind {
  const raw = `${registryId ?? ''} ${command ?? ''}`.toLowerCase();
  if (raw.includes('codex')) return 'codex';
  if (raw.includes('claude')) return 'claude';
  if (raw.includes('opencode')) return 'opencode';
  if (raw.includes('antigravity') || /\bagy\b/.test(raw)) return 'antigravity';
  if (raw.includes('copilot')) return 'copilot';
  if (raw.includes('cursor')) return 'cursor';
  if (raw.includes('gemini')) return 'gemini';
  if (raw.includes('kiro')) return 'kiro';
  return 'generic';
}

export function getHarnessAccountStrategy(registryId?: string | null, command?: string | null): HarnessAccountStrategy {
  const harnessKind = classifyHarnessKind(registryId, command);
  switch (harnessKind) {
    case 'claude':
      return {
        harnessKind,
        envVarSummary: 'CLAUDE_CONFIG_DIR',
        supportsIsolatedAccounts: true,
        supportsAuthOverlay: false,
        supportsCliLogin: true,
        supportsCliLogout: true,
        supportsAuthStatusCheck: true,
        caveat:
          'CLAUDE_CONFIG_DIR isola contas claude.ai e API keys por perfil. Logins Console sem API key usam perfis Anthropic (~/.config/anthropic / ANTHROPIC_PROFILE).',
      };
    case 'codex':
      return {
        harnessKind,
        envVarSummary: 'CODEX_HOME',
        supportsIsolatedAccounts: true,
        supportsAuthOverlay: true,
        supportsCliLogin: true,
        supportsCliLogout: true,
        supportsAuthStatusCheck: true,
      };
    case 'opencode':
      return {
        harnessKind,
        envVarSummary: 'XDG_DATA_HOME + XDG_CONFIG_HOME',
        supportsIsolatedAccounts: true,
        supportsAuthOverlay: false,
        supportsCliLogin: true,
        supportsCliLogout: true,
        supportsAuthStatusCheck: true,
      };
    case 'antigravity':
      return {
        harnessKind,
        envVarSummary: 'HOME',
        supportsIsolatedAccounts: true,
        supportsAuthOverlay: false,
        supportsCliLogin: true,
        supportsCliLogout: true,
        supportsAuthStatusCheck: true,
      };
    case 'copilot':
      return {
        harnessKind,
        envVarSummary: 'COPILOT_HOME',
        supportsIsolatedAccounts: true,
        supportsAuthOverlay: false,
        supportsCliLogin: true,
        supportsCliLogout: true,
        supportsAuthStatusCheck: true,
      };
    case 'cursor':
      return {
        harnessKind,
        envVarSummary: 'HOME / CURSOR_API_KEY',
        supportsIsolatedAccounts: true,
        supportsAuthOverlay: false,
        supportsCliLogin: true,
        supportsCliLogout: true,
        supportsAuthStatusCheck: true,
      };
    case 'gemini':
      return {
        harnessKind,
        envVarSummary: 'GEMINI_CLI_HOME + HOME',
        supportsIsolatedAccounts: true,
        supportsAuthOverlay: false,
        supportsCliLogin: false,
        supportsCliLogout: false,
        supportsAuthStatusCheck: true,
        caveat: 'Gemini CLI autentica na primeira sessão interativa (ou via GEMINI_API_KEY no ambiente da instância).',
      };
    case 'kiro':
      return {
        harnessKind,
        envVarSummary: 'HOME + XDG_DATA_HOME / KIRO_API_KEY',
        supportsIsolatedAccounts: true,
        supportsAuthOverlay: false,
        supportsCliLogin: true,
        supportsCliLogout: true,
        supportsAuthStatusCheck: true,
      };
    default:
      return {
        harnessKind,
        envVarSummary: 'HOME',
        supportsIsolatedAccounts: true,
        supportsAuthOverlay: false,
        supportsCliLogin: false,
        supportsCliLogout: false,
        supportsAuthStatusCheck: false,
      };
  }
}

function expandTilde(raw: string): string {
  if (raw === '~') return homedir();
  if (raw.startsWith('~/')) return join(homedir(), raw.slice(2));
  return raw;
}

@Injectable()
export class AcpProfileHomeService {
  profilesRoot(): string {
    return resolve(join(resolveLilkaDataDirectory(), 'acp-profiles'));
  }

  prepareProfile(input: {
    id: string;
    registryId?: string | null;
    command?: string | null;
    profileMode?: AcpProfileMode | null;
    managedHomeDir?: string | null;
    sharedHomeDir?: string | null;
  }): PreparedAcpProfile {
    const mode: AcpProfileMode = input.profileMode ?? 'default';
    const harness = classifyHarnessKind(input.registryId, input.command);

    if (mode === 'default') {
      const defaultShared = harness === 'codex' ? resolve(join(homedir(), '.codex')) : resolve(homedir());
      return {
        profileMode: 'default',
        managedHomeDir: null,
        sharedHomeDir: null,
        continuationKey: `${harness}:home:${defaultShared}`,
        envData: {},
      };
    }

    const managedHomeDir = input.managedHomeDir?.trim() ? resolve(expandTilde(input.managedHomeDir.trim())) : resolve(join(this.profilesRoot(), input.id));
    mkdirSync(managedHomeDir, { recursive: true, mode: 0o700 });

    if (mode === 'auth_overlay') {
      const sharedHomeDir = input.sharedHomeDir?.trim()
        ? resolve(expandTilde(input.sharedHomeDir.trim()))
        : resolve(join(homedir(), harness === 'codex' ? '.codex' : `.${harness}`));
      this.syncCodexAuthOverlayLinks(sharedHomeDir, managedHomeDir);
      return {
        profileMode: 'auth_overlay',
        managedHomeDir,
        sharedHomeDir,
        continuationKey: `${harness}:home:${sharedHomeDir}`,
        envData: this.buildIsolatedEnv(harness, managedHomeDir),
      };
    }

    return {
      profileMode: 'isolated',
      managedHomeDir,
      sharedHomeDir: null,
      continuationKey: `${harness}:home:${managedHomeDir}`,
      envData: this.buildIsolatedEnv(harness, managedHomeDir),
    };
  }

  resolveRuntimeEnv(
    provider: Pick<AcpProviderEntity, 'id' | 'registryId' | 'command' | 'profileMode' | 'managedHomeDir' | 'sharedHomeDir' | 'envData'>,
  ): Record<string, string> {
    const base = { ...(provider.envData ?? {}) };
    if (!provider.profileMode || provider.profileMode === 'default') return base;
    const prepared = this.prepareProfile(provider);
    return { ...prepared.envData, ...base };
  }

  cleanupProfile(managedHomeDir?: string | null): void {
    if (!managedHomeDir?.trim()) return;
    const target = resolve(managedHomeDir.trim());
    const root = this.profilesRoot();
    if (!target.startsWith(`${root}/`)) return;
    try {
      rmSync(target, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup of managed profile directories.
    }
  }

  private buildIsolatedEnv(harness: HarnessKind, managedHomeDir: string): Record<string, string> {
    switch (harness) {
      case 'codex':
        return { CODEX_HOME: managedHomeDir };
      case 'claude':
        return { CLAUDE_CONFIG_DIR: managedHomeDir };
      case 'opencode': {
        const configDir = join(managedHomeDir, 'config');
        const dataDir = join(managedHomeDir, 'data');
        mkdirSync(configDir, { recursive: true, mode: 0o700 });
        mkdirSync(dataDir, { recursive: true, mode: 0o700 });
        return { XDG_CONFIG_HOME: configDir, XDG_DATA_HOME: dataDir };
      }
      case 'copilot':
        return { COPILOT_HOME: managedHomeDir };
      case 'gemini':
        return { GEMINI_CLI_HOME: managedHomeDir, HOME: managedHomeDir };
      case 'kiro': {
        const configDir = join(managedHomeDir, 'config');
        const dataDir = join(managedHomeDir, 'data');
        mkdirSync(configDir, { recursive: true, mode: 0o700 });
        mkdirSync(dataDir, { recursive: true, mode: 0o700 });
        return { HOME: managedHomeDir, XDG_CONFIG_HOME: configDir, XDG_DATA_HOME: dataDir };
      }
      case 'antigravity':
      case 'cursor':
      default:
        return { HOME: managedHomeDir };
    }
  }

  private syncCodexAuthOverlayLinks(sharedHomeDir: string, overlayHomeDir: string): void {
    if (!existsSync(sharedHomeDir)) return;
    for (const entry of CODEX_OVERLAY_SHARED_ENTRIES) {
      const sourcePath = join(sharedHomeDir, entry);
      if (!existsSync(sourcePath)) continue;
      const linkPath = join(overlayHomeDir, entry);
      try {
        lstatSync(linkPath);
        continue;
      } catch {
        // Link does not exist yet.
      }
      try {
        symlinkSync(sourcePath, linkPath);
      } catch {
        // Ignore symlink race or platform restriction.
      }
    }
  }
}
