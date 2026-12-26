import { describe, expect, it } from 'bun:test';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AcpDirectAgentSyncService } from '@/server/lilka/acps/domain/services/acp-direct-agent-sync.service';
import { AcpProfileHomeService, extractDiscoveredModelsFromConfigOptions } from '@/server/lilka/acps/domain/services/acp-profile-home.service';
import { CreateAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/create-acp-provider.use-case';
import { DeleteAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/delete-acp-provider.use-case';
import { InstallFromRegistryUseCase } from '@/server/lilka/acps/domain/use-cases/install-from-registry.use-case';
import { TestAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/test-acp-provider.use-case';
import { AcpProviderRepositoryAdapter } from '@/server/lilka/acps/outbound/adapters/acp-provider.repository.adapter';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

const logger = { debug() {}, info() {}, warn() {} } as any;

describe('ACP multi-instance profiles, discovered models, and ACP_DIRECT agents (Phase 2)', () => {
  it('creates isolated and auth_overlay profile homes with shared continuationKey and without symlinking auth.json', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'lilka-acp-profile-test-'));
    const sharedCodex = join(tempDir, 'shared-codex');
    mkdirSync(sharedCodex, { recursive: true });
    writeFileSync(join(sharedCodex, 'config.toml'), 'model = "gpt-5.4"\n');
    writeFileSync(join(sharedCodex, 'auth.json'), '{"secret":"do-not-link"}');

    const service = new AcpProfileHomeService();
    try {
      const overlayA = service.prepareProfile({
        id: 'codex-a',
        registryId: 'codex',
        command: 'codex',
        profileMode: 'auth_overlay',
        managedHomeDir: join(tempDir, 'overlay-a'),
        sharedHomeDir: sharedCodex,
      });
      const overlayB = service.prepareProfile({
        id: 'codex-b',
        registryId: 'codex',
        command: 'codex',
        profileMode: 'auth_overlay',
        managedHomeDir: join(tempDir, 'overlay-b'),
        sharedHomeDir: sharedCodex,
      });
      expect(overlayA.continuationKey).toBe(overlayB.continuationKey);
      expect(overlayA.envData.CODEX_HOME).toBe(overlayA.managedHomeDir!);
      expect(overlayB.envData.CODEX_HOME).toBe(overlayB.managedHomeDir!);
      expect(lstatSync(join(overlayA.managedHomeDir!, 'config.toml')).isSymbolicLink()).toBe(true);
      expect(existsSync(join(overlayA.managedHomeDir!, 'auth.json'))).toBe(false);

      const isolatedClaude = service.prepareProfile({
        id: 'claude-work',
        registryId: 'claude-code',
        command: 'claude',
        profileMode: 'isolated',
        managedHomeDir: join(tempDir, 'claude-work'),
      });
      expect(isolatedClaude.envData.CLAUDE_CONFIG_DIR).toBe(isolatedClaude.managedHomeDir!);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('extracts discovered models from ACP configOptions', () => {
    const models = extractDiscoveredModelsFromConfigOptions([
      {
        id: 'model',
        name: 'Model',
        category: 'model',
        type: 'select',
        currentValue: 'gpt-astra-6.3',
        options: [
          { value: 'gpt-astra-6.3', name: 'GPT Astra 6.3' },
          { value: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
        ],
      },
      {
        id: 'effort',
        name: 'Effort',
        category: 'thought_level',
        type: 'select',
        options: [{ value: 'high', name: 'High' }],
      },
    ]);
    expect(models).toEqual([
      { slug: 'gpt-astra-6.3', name: 'GPT Astra 6.3', optionId: 'model' },
      { slug: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', optionId: 'model' },
    ]);
  });

  it('installs multiple instances of the same registryId, persists discoveredModels, and keeps ACP_DIRECT agents synced on create/delete', async () => {
    const db = await createLilkaSqliteDataSource().initialize();

    const repo = new AcpProviderRepositoryAdapter(db.getRepository(AcpProviderEntity), logger);
    const profileHome = new AcpProfileHomeService();
    const directSync = new AcpDirectAgentSyncService(logger, db);
    const fakeStream = {
      discoverOptions: async () => ({
        ok: true,
        configOptions: [
          {
            id: 'model',
            name: 'Model',
            category: 'model',
            type: 'select' as const,
            currentValue: 'gpt-5.4',
            options: [
              { value: 'gpt-5.4', name: 'GPT-5.4' },
              { value: 'gpt-5.3-codex', name: 'GPT-5.3 Codex' },
            ],
          },
        ],
        modes: null,
        availableCommands: [],
      }),
    } as any;
    const fakeRegistry = {
      resolveInstallSpec: async (registryId: string) => ({
        registryId,
        name: 'Codex',
        version: '1.0.0',
        command: 'codex-acp',
        args: ['acp'],
        envData: {},
        distributionType: 'path' as const,
      }),
    } as any;
    const fakeWarmSession = { assertProviderAvailableForDeletion() {} } as any;
    const fakeInstallService = { removeInstallAtomically: async (_id: string, commit: () => Promise<void>) => commit() } as any;

    const install = new InstallFromRegistryUseCase(logger, fakeRegistry, fakeInstallService, repo, fakeStream, profileHome, directSync);
    const testProvider = new TestAcpProviderUseCase(logger, repo, fakeStream, profileHome);
    const create = new CreateAcpProviderUseCase(logger, repo, profileHome, directSync);
    const remove = new DeleteAcpProviderUseCase(logger, repo, fakeInstallService, fakeWarmSession, profileHome, directSync);

    try {
      const first = await install.execute('codex', { instanceName: 'Codex Pessoal', profileMode: 'default' });
      const second = await install.execute('codex', { createNewInstance: true, instanceName: 'Codex Trabalho', profileMode: 'isolated' });
      const custom = await create.execute({ name: 'Cursor', command: 'cursor-agent', args: ['acp'] });

      expect(first.id).not.toBe(second.id);
      expect(first.discoveredModels).toHaveLength(2);
      expect(second.discoveredModels).toHaveLength(2);
      expect(second.profileMode).toBe('isolated');
      expect(second.envData?.CODEX_HOME).toBeTruthy();

      const retested = await testProvider.execute(custom.id);
      expect(retested.provider.discoveredModels).toHaveLength(2);

      const agents = await db.getRepository(AgentEntity).find();
      const directAgents = agents.filter((a) => a.type === AgentType.ACP_DIRECT);
      expect(directAgents).toHaveLength(3);
      expect(directAgents.map((a) => a.name).sort()).toEqual(['Codex Pessoal', 'Codex Trabalho', 'Cursor']);
      expect(directAgents.find((a) => a.managedAcpProviderId === second.id)?.executionSequence).toEqual([{ type: 'acp', id: second.id, registryId: 'codex' }]);

      await remove.execute(second.id);
      const remainingDirect = (await db.getRepository(AgentEntity).find()).filter((a) => a.type === AgentType.ACP_DIRECT);
      expect(remainingDirect).toHaveLength(2);
      expect(remainingDirect.some((a) => a.managedAcpProviderId === second.id)).toBe(false);
    } finally {
      await db.destroy();
    }
  });
});
