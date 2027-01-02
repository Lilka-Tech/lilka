import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ExternalVaultSyncService } from '@/server/lilka/secrets/domain/services/external-vault-sync.service';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';
import type { UserConfigFileService } from '@/server/lilka/user-settings/domain/services/user-config-file.service';
import type { CliProcessRunner } from '@/shared/vault-providers/adapters/onepassword-cli.adapter';
import type { VaultProvidersUserConfig } from '@/shared/vault-providers/vault-provider-config.schema';

describe('ExternalVaultSyncService', () => {
  let root: string;
  let storedConfig: VaultProvidersUserConfig;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'lilka-vault-sync-'));
    storedConfig = {
      default_env_provider: '1password',
      providers: [{ id: '1password', type: '1password_cli', enabled: true, label: '1Password', binary_path: '/bin/sh' }],
    };
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  function createService(runner: CliProcessRunner) {
    const projectRepo = {
      findOneBy: async () => ({ id: 'proj-1', ownerId: 'user-1', localFolderPath: root }),
    };
    const userSettings = {
      execute: async () => ({ id: 'user-1', activeAccountId: 'user-1' }),
    };
    const userConfig = {
      getVaultProvidersConfig: async () => storedConfig,
      saveVaultProvidersConfig: async (next: VaultProvidersUserConfig) => {
        storedConfig = next;
        return next;
      },
    } as unknown as UserConfigFileService;
    const localVault = new LocalSecretVaultService(undefined, undefined, userSettings as never, projectRepo as never, undefined);
    const service = new ExternalVaultSyncService(localVault, userConfig, runner);
    return { service, localVault };
  }

  it('binds references, pulls in batch into 0600 .agents/.env, updates .gitignore/.env.example, and pushes local keys', async () => {
    let injectCalls = 0;
    const runner: CliProcessRunner = async (_bin, args, opts) => {
      if (args[0] === 'inject') {
        injectCalls += 1;
        return {
          exitCode: 0,
          stdout: (opts?.stdin ?? '').replace('{{ op://Team/App/OPENAI }}', 'sk-from-vault'),
          stderr: '',
        };
      }
      if (args[0] === 'item' && args[1] === 'create') {
        const body = JSON.parse(opts?.stdin ?? '{}');
        expect(args.join(' ')).not.toContain('local-only-secret');
        expect(body.fields[0].value).toBe('local-only-secret');
        return {
          exitCode: 0,
          stdout: JSON.stringify({
            id: 'new-item-1',
            title: body.title,
            vault: { id: 'vault-team', name: 'Team' },
            fields: [{ label: body.fields[0].label, reference: 'op://Team/STRIPE_KEY/STRIPE_KEY' }],
          }),
          stderr: '',
        };
      }
      throw new Error(`Unexpected op invocation: ${args.join(' ')}`);
    };

    const { service, localVault } = createService(runner);

    await service.bindProjectSecret('user-1', 'proj-1', {
      key: 'OPENAI_API_KEY',
      ref: 'op://Team/App/OPENAI',
      provider: '1password',
      required: true,
    });
    const beforePull = await service.getProjectSyncStatus('user-1', 'proj-1');
    expect(beforePull.counts.missingLocal).toBe(1);
    expect(beforePull.entries[0]?.status).toBe('missing_local');

    const pulled = await service.pullProjectSecrets('user-1', 'proj-1');
    expect(injectCalls).toBe(1);
    expect(pulled.pulledKeys).toEqual(['OPENAI_API_KEY']);

    const envFileStat = await stat(join(root, '.agents', '.env'));
    expect(envFileStat.mode & 0o777).toBe(0o600);
    const gitignore = await readFile(join(root, '.agents', '.gitignore'), 'utf8');
    expect(gitignore).toContain('.env');

    await localVault.upsertUserProjectSecret('user-1', 'proj-1', 'STRIPE_KEY', 'local-only-secret');
    const midStatus = await service.getProjectSyncStatus('user-1', 'proj-1');
    expect(midStatus.entries.find((entry) => entry.key === 'STRIPE_KEY')?.status).toBe('unmapped_local');

    const pushed = await service.pushProjectSecret('user-1', 'proj-1', {
      key: 'STRIPE_KEY',
      vaultId: 'vault-team',
    });
    expect(pushed.reference).toBe('op://Team/STRIPE_KEY/STRIPE_KEY');

    const finalStatus = await service.getProjectSyncStatus('user-1', 'proj-1');
    expect(finalStatus.counts.synced).toBe(2);
    const manifestRaw = await readFile(join(root, '.agents', 'secrets.yaml'), 'utf8');
    expect(manifestRaw).not.toContain('sk-from-vault');
    expect(manifestRaw).not.toContain('local-only-secret');
  });
});
