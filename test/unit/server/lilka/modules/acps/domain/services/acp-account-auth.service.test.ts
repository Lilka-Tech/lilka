import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AcpAccountAuthService, stripAcpServerArgs } from '@/server/lilka/acps/domain/services/acp-account-auth.service';
import { AcpProfileHomeService, getHarnessAccountStrategy } from '@/server/lilka/acps/domain/services/acp-profile-home.service';
import type { UUID } from '@/server/shared/types/uuid';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeLogger() {
  return { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never;
}

function makeProvider(overrides: Partial<AcpProviderEntity>): AcpProviderEntity {
  return {
    id: '11111111-1111-4111-8111-111111111111' as UUID,
    name: 'Test Provider',
    command: 'test-cli',
    args: null,
    envData: null,
    registryId: null,
    profileMode: 'isolated',
    managedHomeDir: makeTempDir('lilka-acp-prof-'),
    sharedHomeDir: null,
    continuationKey: null,
    authLabel: null,
    ...overrides,
  } as AcpProviderEntity;
}

describe('AcpAccountAuthService & multi-harness isolation matrix', () => {
  const profileService = new AcpProfileHomeService();
  const authService = new AcpAccountAuthService(makeLogger(), {} as never, profileService);

  it('strips ACP server flags before appending CLI auth subcommands', () => {
    expect(stripAcpServerArgs(['acp', '--process-per-session'])).toEqual([]);
    expect(stripAcpServerArgs(['-y', '@github/copilot@1.0.129', '--acp'])).toEqual(['-y', '@github/copilot@1.0.129']);
    expect(stripAcpServerArgs(['acp'])).toEqual([]);
  });

  it('maps Claude ACP wrapper to claude auth login/logout with CLAUDE_CONFIG_DIR isolation', () => {
    const provider = makeProvider({
      registryId: 'claude-acp',
      command: '/tmp/claude-agent-acp',
      args: null,
    });
    const login = authService.resolveLoginCommand(provider, { authMethod: 'claudeai', email: 'work@company.com' });
    expect(login?.command).toBe('claude');
    expect(login?.args).toEqual(['auth', 'login', '--claudeai', '--email', 'work@company.com']);
    expect(login?.env.CLAUDE_CONFIG_DIR).toBe(provider.managedHomeDir!);

    const logout = authService.resolveLogoutCommand(provider);
    expect(logout?.command).toBe('claude');
    expect(logout?.args).toEqual(['auth', 'logout']);
    expect(logout?.env.CLAUDE_CONFIG_DIR).toBe(provider.managedHomeDir!);
  });

  it('maps Codex ACP wrapper to codex login/logout with CODEX_HOME isolation and detects auth.json', () => {
    const provider = makeProvider({
      registryId: 'codex-acp',
      command: 'npx',
      args: ['-y', '@agentclientprotocol/codex-acp@2.18.0'],
    });
    const login = authService.resolveLoginCommand(provider);
    expect(login?.command).toBe('codex');
    expect(login?.args).toEqual(['login']);
    expect(login?.env.CODEX_HOME).toBe(provider.managedHomeDir!);

    writeFileSync(join(provider.managedHomeDir!, 'auth.json'), '{}', 'utf8');
    const status = authService.inspectProviderAuthStatus(provider);
    expect(status.loggedIn).toBe(true);
    expect(status.method).toBe('oauth_profile');
    expect(status.envVarSummary).toBe('CODEX_HOME');
    expect(status.supportsAuthOverlay).toBe(true);
  });

  it('maps OpenCode, Antigravity, Copilot, Cursor, Gemini, and Kiro to their official profile env vars and login commands', () => {
    const opencode = makeProvider({ registryId: 'opencode', command: '/tmp/opencode', args: ['acp'] });
    const ocLogin = authService.resolveLoginCommand(opencode);
    expect(ocLogin?.command).toBe('/tmp/opencode');
    expect(ocLogin?.args).toEqual(['auth', 'login']);
    expect(ocLogin?.env.XDG_DATA_HOME).toBe(join(opencode.managedHomeDir!, 'data'));
    expect(ocLogin?.env.XDG_CONFIG_HOME).toBe(join(opencode.managedHomeDir!, 'config'));

    const agy = makeProvider({ registryId: 'antigravity-acp', command: '/tmp/antigravity', args: ['acp', '--process-per-session'] });
    const agyLogin = authService.resolveLoginCommand(agy);
    expect(agyLogin?.command).toBe('/tmp/antigravity');
    expect(agyLogin?.args).toEqual(['login']);
    expect(agyLogin?.env.HOME).toBe(agy.managedHomeDir!);

    const copilot = makeProvider({ registryId: 'github-copilot-cli', command: 'npx', args: ['-y', '@github/copilot@1.0.129', '--acp'] });
    const cpLogin = authService.resolveLoginCommand(copilot);
    expect(cpLogin?.command).toBe('npx');
    expect(cpLogin?.args).toEqual(['-y', '@github/copilot@1.0.129', 'login']);
    expect(cpLogin?.env.COPILOT_HOME).toBe(copilot.managedHomeDir!);

    const cursor = makeProvider({
      registryId: 'cursor',
      command: '/tmp/cursor-agent',
      args: ['acp'],
      envData: { CURSOR_API_KEY: 'cur_test_key' },
    });
    expect(authService.resolveLoginCommand(cursor)?.args).toEqual(['login']);
    const cursorStatus = authService.inspectProviderAuthStatus(cursor);
    expect(cursorStatus.loggedIn).toBe(true);
    expect(cursorStatus.method).toBe('api_key');

    const gemini = makeProvider({ registryId: 'gemini', command: 'npx', args: ['-y', '@google/gemini-cli', '--acp'] });
    expect(authService.resolveLoginCommand(gemini)).toBeNull();
    expect(profileService.resolveRuntimeEnv(gemini).GEMINI_CLI_HOME).toBe(gemini.managedHomeDir!);
    expect(getHarnessAccountStrategy('gemini', 'npx').envVarSummary).toBe('GEMINI_CLI_HOME + HOME');

    const kiro = makeProvider({ registryId: 'kiro', command: '/tmp/kiro-cli', args: ['acp'] });
    const kiroLogin = authService.resolveLoginCommand(kiro);
    expect(kiroLogin?.args).toEqual(['login']);
    expect(kiroLogin?.env.HOME).toBe(kiro.managedHomeDir!);
    expect(kiroLogin?.env.XDG_DATA_HOME).toBe(join(kiro.managedHomeDir!, 'data'));
  });
});
