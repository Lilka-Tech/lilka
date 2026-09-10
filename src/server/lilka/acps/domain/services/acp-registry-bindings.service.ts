import { BadRequestException, Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { ACP_REGISTRY_ID_PATTERN } from '@/server/shared/types/acp-registry-id';
import type { UUID } from '@/server/shared/types/uuid';
import { AcpProviderEntity } from '../entities/acp-provider.entity';

type RegistryBinding = { registryId: string; providerId: string | null; name?: string };

/** Account-owned preferences stay local; never projected into a Harness. */
@Injectable()
export class AcpRegistryBindingsService implements OnModuleInit {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly settings: GetOrCreateDefaultUserSettingsUseCase,
  ) {}

  async onModuleInit() {
    await this.db.query(
      `CREATE TABLE IF NOT EXISTS acp_registry_binding (ownerId varchar NOT NULL, registryId varchar NOT NULL, providerId varchar NOT NULL, PRIMARY KEY(ownerId, registryId))`,
    );
    await this.db.query(
      'CREATE TABLE IF NOT EXISTS acp_registry_requirement (ownerId varchar NOT NULL, registryId varchar NOT NULL, name varchar NOT NULL, PRIMARY KEY(ownerId, registryId))',
    );
    // Legacy project choices predate account namespaces. Adopt unambiguous, identifiable
    // registries only once, for the currently active local owner; never into later accounts.
    await this.db.query('CREATE TABLE IF NOT EXISTS acp_registry_binding_migration (id integer PRIMARY KEY, ownerId varchar NOT NULL)');
    const migrated = await this.db.query('SELECT id FROM acp_registry_binding_migration WHERE id = 1');
    if (migrated.length) return;
    const owner = await this.owner();
    const tables = await this.db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'project_sync_mapping_entity'");
    if (tables.length) {
      const candidates = await this.db.query(`SELECT lower(source.registryId) AS registryId, min(mapping.localId) AS providerId
        FROM project_sync_mapping_entity mapping
        JOIN acp_provider_entity source ON source.id = substr(mapping.harnessRef, 14)
        JOIN acp_provider_entity target ON target.id = mapping.localId
        WHERE mapping.entityType = 'acp-provider' AND source.registryId IS NOT NULL
        GROUP BY lower(source.registryId) HAVING count(DISTINCT mapping.localId) = 1`);
      for (const candidate of candidates) {
        await this.db.query('INSERT OR IGNORE INTO acp_registry_binding(ownerId, registryId, providerId) VALUES (?, ?, ?)', [
          owner,
          candidate.registryId,
          candidate.providerId,
        ]);
      }
    }
    await this.db.query('INSERT OR IGNORE INTO acp_registry_binding_migration(id, ownerId) VALUES (1, ?)', [owner]);
    await this.cleanupSupersededLegacyRequirements(owner);
  }

  /**
   * Removes stale `legacy.<providerUuid>` requirement rows that duplicate an already-satisfied
   * registry ACP. A legacy requirement is superseded when its source provider carries a real
   * registryId that is either bound for this owner or installed as a local provider. Idempotent,
   * so it also heals rows written before requirements began keying on the real registryId.
   */
  private async cleanupSupersededLegacyRequirements(owner: string): Promise<void> {
    const hasProviderTable = await this.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='acp_provider_entity'");
    if (!hasProviderTable.length) return;
    const legacy: Array<{ registryId: string }> = await this.db.query(
      "SELECT registryId FROM acp_registry_requirement WHERE ownerId = ? AND registryId LIKE 'legacy.%'",
      [owner],
    );
    for (const row of legacy) {
      const providerId = row.registryId.slice('legacy.'.length);
      const source: Array<{ registryId: string | null }> = await this.db.query('SELECT registryId FROM acp_provider_entity WHERE id = ?', [providerId]);
      const realRegistryId = source[0]?.registryId?.toLowerCase();
      if (!realRegistryId) continue;
      const bound = await this.db.query('SELECT 1 FROM acp_registry_binding WHERE ownerId = ? AND registryId = ? LIMIT 1', [owner, realRegistryId]);
      const installed = await this.db.query('SELECT 1 FROM acp_provider_entity WHERE lower(registryId) = ? LIMIT 1', [realRegistryId]);
      if (bound.length || installed.length) {
        await this.db.query('DELETE FROM acp_registry_requirement WHERE ownerId = ? AND registryId = ?', [owner, row.registryId]);
      }
    }
  }

  private async owner() {
    const settings = await this.settings.execute();
    return settings.activeAccountId ? `account:${settings.activeAccountId}` : `local:${settings.id}`;
  }

  async list(): Promise<RegistryBinding[]> {
    return this.listForOwner(await this.owner());
  }

  private async listForOwner(owner: string): Promise<RegistryBinding[]> {
    return this.db.query(
      `SELECT b.registryId, b.providerId, COALESCE(r.name, b.registryId) AS name
      FROM acp_registry_binding b LEFT JOIN acp_registry_requirement r ON r.ownerId=b.ownerId AND r.registryId=b.registryId WHERE b.ownerId=?
      UNION ALL SELECT r.registryId, NULL AS providerId, r.name FROM acp_registry_requirement r
      WHERE r.ownerId=? AND NOT EXISTS (SELECT 1 FROM acp_registry_binding b WHERE b.ownerId=r.ownerId AND b.registryId=r.registryId) ORDER BY registryId`,
      [owner, owner],
    );
  }

  async registerRequirement(ref: string, name: string, registryId?: string): Promise<string> {
    return this.registerRequirementForOwner(await this.owner(), ref, name, registryId);
  }

  private async registerRequirementForOwner(owner: string, ref: string, name: string, registryId?: string): Promise<string> {
    const key = registryId ?? `legacy.${ref.slice('acp-provider:'.length)}`;
    if (!ACP_REGISTRY_ID_PATTERN.test(key)) throw new BadRequestException('Identidade do requisito ACP inválida');
    await this.db.query(
      'INSERT INTO acp_registry_requirement(ownerId, registryId, name) VALUES (?, ?, ?) ON CONFLICT(ownerId, registryId) DO UPDATE SET name=excluded.name',
      [owner, key.toLowerCase(), name],
    );
    return key.toLowerCase();
  }

  /** One owner/choice snapshot for an entire import, including pending requirement writes. */
  async captureResolver() {
    const owner = await this.owner();
    const bindings = await this.listForOwner(owner);
    return {
      registerRequirement: (ref: string, name: string, registryId?: string) => this.registerRequirementForOwner(owner, ref, name, registryId),
      resolve: (registryId?: string | null, fallbackId?: string | null) => this.resolveWithBindings(bindings, registryId, fallbackId),
    };
  }

  async set(registryId: string, providerId: string | null) {
    if (!ACP_REGISTRY_ID_PATTERN.test(registryId)) throw new BadRequestException('Registry ACP inválido');
    const owner = await this.owner();
    const key = registryId.toLowerCase();
    if (providerId === null) {
      await this.db.query('DELETE FROM acp_registry_binding WHERE ownerId = ? AND registryId = ?', [owner, key]);
      return;
    }
    if (!(await this.db.getRepository(AcpProviderEntity).findOneBy({ id: providerId as UUID }))) throw new BadRequestException('ACP local não encontrado');
    await this.db.query(
      'INSERT INTO acp_registry_binding(ownerId, registryId, providerId) VALUES (?, ?, ?) ON CONFLICT(ownerId, registryId) DO UPDATE SET providerId = excluded.providerId',
      [owner, key, providerId],
    );
  }

  async resolve(registryId?: string | null, fallbackId?: string | null): Promise<AcpProviderEntity | null> {
    return this.resolveWithBindings(await this.list(), registryId, fallbackId);
  }

  private async resolveWithBindings(bindings: RegistryBinding[], registryId?: string | null, fallbackId?: string | null): Promise<AcpProviderEntity | null> {
    const repo = this.db.getRepository(AcpProviderEntity);
    if (registryId) {
      const binding = bindings.find((item) => item.registryId === registryId.toLowerCase());
      if (binding?.providerId) {
        const target = await repo.findOneBy({ id: binding.providerId as UUID });
        if (!target) throw new BadRequestException('O ACP escolhido no Perfil foi removido. Atualize o mapeamento ACP no Perfil.');
        return target;
      }
      const same = await repo.findOneBy({ registryId });
      if (same) return same;
    }
    return fallbackId ? repo.findOneBy({ id: fallbackId as UUID }) : null;
  }

  async resolveAgent<T extends AgentEntity>(source: T): Promise<T> {
    const bindings = await this.list(); // Capture account and choices once for this execution.
    const agent = { ...source };
    let replaced = false;
    agent.resolvedExecutionSequence = await Promise.all(
      (source.resolvedExecutionSequence ?? []).map(async (entry) => {
        if (entry.type !== 'acp') return entry;
        const required = source.executionSequence?.find((item) => item.type === 'acp' && item.id === entry.id)?.registryId ?? entry.entity.registryId;
        const target = await this.resolveWithBindings(bindings, required, entry.id);
        if (!target) return entry;
        replaced ||= target.id !== entry.id;
        return { ...entry, id: target.id, entity: target };
      }),
    );
    if (source.acpProvider) {
      const target = await this.resolveWithBindings(bindings, source.acpProvider.registryId, source.acpProvider.id);
      if (target) {
        replaced ||= target.id !== source.acpProvider.id;
        agent.acpProvider = target;
      }
    }
    agent.fallbackAcpProviders = await Promise.all(
      (source.fallbackAcpProviders ?? []).map(async (provider) => {
        const target = await this.resolveWithBindings(bindings, provider.registryId, provider.id);
        replaced ||= Boolean(target && target.id !== provider.id);
        return target ?? provider;
      }),
    );
    // Native options belong to a particular backend; never send Cursor options to Codex.
    if (replaced) agent.acpOptions = null;
    return agent;
  }
}
