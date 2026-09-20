import { BadRequestException, Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { ACP_REGISTRY_ID_PATTERN } from '@/server/shared/types/acp-registry-id';
import type { UUID } from '@/server/shared/types/uuid';
import { AcpProviderEntity } from '../entities/acp-provider.entity';

type RegistryBinding = { registryId: string; providerId: string | null; name?: string };

/**
 * Maps a portable ACP `registryId` (e.g. `opencode`, `cursor`) to a local ACP
 * provider, scoped per account. Bindings are account-owned preferences and are
 * never projected into a Harness. Resolution keys strictly on the real
 * registryId; there are no synthetic identifiers.
 */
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
    // Drop any residual machinery from earlier synthetic-identifier schemes so no
    // `legacy.<uuid>` rows or requirement placeholders can survive.
    await this.db.query("DELETE FROM acp_registry_binding WHERE registryId LIKE 'legacy.%'");
    await this.db.query('DROP TABLE IF EXISTS acp_registry_requirement');
    await this.db.query('DROP TABLE IF EXISTS acp_registry_binding_migration');
  }

  private async owner() {
    const settings = await this.settings.execute();
    return settings.activeAccountId ? `account:${settings.activeAccountId}` : `local:${settings.id}`;
  }

  async list(): Promise<RegistryBinding[]> {
    return this.listForOwner(await this.owner());
  }

  private async listForOwner(owner: string): Promise<RegistryBinding[]> {
    return this.db.query('SELECT registryId, providerId, registryId AS name FROM acp_registry_binding WHERE ownerId = ? ORDER BY registryId', [owner]);
  }

  /** One owner/choice snapshot for an entire import. */
  async captureResolver() {
    const owner = await this.owner();
    const bindings = await this.listForOwner(owner);
    return {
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
