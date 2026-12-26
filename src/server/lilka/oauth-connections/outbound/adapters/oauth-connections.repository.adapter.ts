import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { OAuthConnectionEntity, type OAuthConnectionStatus } from '../../domain/entities/oauth-connection.entity';
import { OAuthConnectionCreateData, OAuthConnectionsRepository, type OAuthPromoteOptions } from '../../domain/repositories/oauth-connections.repository';
import { decryptToken, encryptToken } from '../../domain/services/token-encryption.service';

@Injectable()
export class OAuthConnectionsRepositoryAdapter implements OAuthConnectionsRepository {
  constructor(
    @InjectPinoLogger(OAuthConnectionsRepository.name)
    private readonly logger: PinoLogger,
    @InjectRepository(OAuthConnectionEntity)
    private readonly repo: Repository<OAuthConnectionEntity>,
  ) {}

  async findAll(): Promise<OAuthConnectionEntity[]> {
    const results = await this.repo.find({ order: { isDefault: 'DESC', createdAt: 'ASC' } });
    return results.map((r) => this.decryptEntity(r));
  }

  async findAllByProvider(providerName: string): Promise<OAuthConnectionEntity[]> {
    const results = await this.repo.find({ where: { providerName }, order: { isDefault: 'DESC', createdAt: 'ASC' } });
    return results.map((r) => this.decryptEntity(r));
  }

  async findDefaultByProvider(providerName: string): Promise<OAuthConnectionEntity | null> {
    const candidates = await this.repo.find({ where: { providerName }, order: { isDefault: 'DESC', createdAt: 'ASC' } });
    const chosen =
      candidates.find((item) => item.isDefault && item.status === 'connected') ??
      candidates.find((item) => item.isDefault) ??
      candidates.find((item) => item.status === 'connected') ??
      candidates[0] ??
      null;
    return chosen ? this.decryptEntity(chosen) : null;
  }

  async findByProvider(providerName: string): Promise<OAuthConnectionEntity | null> {
    return this.findDefaultByProvider(providerName);
  }

  async findById(id: string): Promise<OAuthConnectionEntity | null> {
    const result = await this.repo.findOne({ where: { id } });
    return result ? this.decryptEntity(result) : null;
  }

  async create(data: OAuthConnectionCreateData): Promise<OAuthConnectionEntity> {
    this.logger.info(`creating oauth connection for ${data.providerName}`);
    const existingCount = await this.repo.count({ where: { providerName: data.providerName } });
    const entity = this.repo.create({
      ...data,
      label: data.label ?? null,
      isDefault: data.isDefault ?? existingCount === 0,
      accountPlan: data.accountPlan ?? null,
      accessToken: data.accessToken ? encryptToken(data.accessToken) : undefined,
      refreshToken: data.refreshToken ? encryptToken(data.refreshToken) : undefined,
      idToken: data.idToken ? encryptToken(data.idToken) : undefined,
      status: 'connected' as OAuthConnectionStatus,
    });
    const saved = await this.repo.save(entity);
    return this.decryptEntity(saved);
  }

  async promote(
    data: OAuthConnectionCreateData,
    previous: { id: string; updatedAt: Date } | null,
    options?: OAuthPromoteOptions,
  ): Promise<OAuthConnectionEntity> {
    return runSerializedTransaction(this.repo.manager.connection, async (manager) => {
      const repository = manager.getRepository(OAuthConnectionEntity);
      if (options?.mode === 'add') {
        const siblings = await repository.find({ where: { providerName: data.providerName }, order: { isDefault: 'DESC', createdAt: 'ASC' } });
        const matched = data.accountId ? siblings.find((item) => item.accountId === data.accountId) : undefined;
        if (matched) {
          const next = repository.create({
            id: matched.id,
            createdAt: matched.createdAt,
            ...data,
            label: data.label !== undefined ? data.label : matched.label,
            isDefault: data.isDefault ?? matched.isDefault,
            accountPlan: data.accountPlan !== undefined ? data.accountPlan : matched.accountPlan,
            accessToken: data.accessToken ? encryptToken(data.accessToken) : (null as any),
            refreshToken: data.refreshToken ? encryptToken(data.refreshToken) : (null as any),
            idToken: data.idToken ? encryptToken(data.idToken) : (null as any),
            accountId: data.accountId ?? (null as any),
            userEmail: data.userEmail ?? (null as any),
            userName: data.userName ?? (null as any),
            tokenExpiresAt: data.tokenExpiresAt ?? (null as any),
            status: 'connected' as OAuthConnectionStatus,
            updatedAt: new Date(Math.max(Date.now(), matched.updatedAt.getTime() + 1)),
          });
          await repository.save(next);
          return this.decryptEntity(await repository.findOneByOrFail({ id: matched.id }));
        }
        const created = repository.create({
          ...data,
          label: data.label ?? null,
          isDefault: data.isDefault ?? siblings.length === 0,
          accountPlan: data.accountPlan ?? null,
          accessToken: data.accessToken ? encryptToken(data.accessToken) : (null as any),
          refreshToken: data.refreshToken ? encryptToken(data.refreshToken) : (null as any),
          idToken: data.idToken ? encryptToken(data.idToken) : (null as any),
          accountId: data.accountId ?? (null as any),
          userEmail: data.userEmail ?? (null as any),
          userName: data.userName ?? (null as any),
          tokenExpiresAt: data.tokenExpiresAt ?? (null as any),
          status: 'connected' as OAuthConnectionStatus,
        });
        return this.decryptEntity(await repository.save(created));
      }

      const current = previous
        ? await repository.findOne({ where: { id: previous.id, providerName: data.providerName } })
        : await repository.findOne({ where: { providerName: data.providerName } });
      if (previous ? !current || current.id !== previous.id || current.updatedAt.getTime() !== previous.updatedAt.getTime() : Boolean(current)) {
        throw new Error('OAuth connection changed during validation. Restart the connection flow.');
      }
      const existingCount = current ? 1 : await repository.count({ where: { providerName: data.providerName } });
      const candidate = repository.create({
        ...(current ? { id: current.id, createdAt: current.createdAt } : {}),
        ...data,
        label: data.label !== undefined ? data.label : (current?.label ?? null),
        isDefault: data.isDefault ?? (current ? current.isDefault : existingCount === 0),
        accountPlan: data.accountPlan !== undefined ? data.accountPlan : (current?.accountPlan ?? null),
        accessToken: data.accessToken ? encryptToken(data.accessToken) : (null as any),
        refreshToken: data.refreshToken ? encryptToken(data.refreshToken) : (null as any),
        idToken: data.idToken ? encryptToken(data.idToken) : (null as any),
        accountId: data.accountId ?? (null as any),
        userEmail: data.userEmail ?? (null as any),
        userName: data.userName ?? (null as any),
        tokenExpiresAt: data.tokenExpiresAt ?? (null as any),
        status: 'connected' as OAuthConnectionStatus,
      });
      if (current) {
        candidate.updatedAt = new Date(Math.max(Date.now(), current.updatedAt.getTime() + 1));
        const changed = await this.conditionalUpdate(repository, current.id, current.updatedAt, candidate);
        if (changed.affected !== 1) throw new Error('OAuth connection changed during validation. Restart the connection flow.');
        return this.decryptEntity(await repository.findOneByOrFail({ id: current.id }));
      }
      return this.decryptEntity(await repository.save(candidate));
    });
  }

  async updateTokens(id: string, accessToken: string, refreshToken: string, expiresAt?: Date, idToken?: string): Promise<void> {
    await this.repo.update(id, {
      accessToken: encryptToken(accessToken),
      refreshToken: encryptToken(refreshToken),
      ...(idToken ? { idToken: encryptToken(idToken) } : {}),
      tokenExpiresAt: expiresAt,
      status: 'connected' as OAuthConnectionStatus,
    });
  }

  async updateLabel(id: string, label: string | null): Promise<OAuthConnectionEntity | null> {
    const existing = await this.repo.findOne({ where: { id } });
    if (!existing) return null;
    const normalized = label?.trim() || null;
    await this.repo.update(id, { label: normalized });
    const updated = await this.repo.findOne({ where: { id } });
    return updated ? this.decryptEntity(updated) : null;
  }

  async setDefault(id: string): Promise<OAuthConnectionEntity | null> {
    return runSerializedTransaction(this.repo.manager.connection, async (manager) => {
      const repository = manager.getRepository(OAuthConnectionEntity);
      const target = await repository.findOne({ where: { id } });
      if (!target) return null;
      await repository
        .createQueryBuilder()
        .update(OAuthConnectionEntity)
        .set({ isDefault: false })
        .where('providerName = :providerName', { providerName: target.providerName })
        .execute();
      await repository.update(id, { isDefault: true });
      const updated = await repository.findOne({ where: { id } });
      return updated ? this.decryptEntity(updated) : null;
    });
  }

  async updateStatusIfUnchanged(id: string, updatedAt: Date, status: OAuthConnectionStatus): Promise<boolean> {
    const changed = await serializeDataSourceWrite(this.repo.manager.connection, () =>
      this.conditionalUpdate(this.repo, id, updatedAt, { status, updatedAt: new Date(Math.max(Date.now(), updatedAt.getTime() + 1)) }),
    );
    return changed.affected === 1;
  }

  async updateStatus(id: string, status: OAuthConnectionStatus): Promise<void> {
    await this.repo.update(id, { status });
  }

  async delete(id: string): Promise<void> {
    await runSerializedTransaction(this.repo.manager.connection, async (manager) => {
      const repository = manager.getRepository(OAuthConnectionEntity);
      const target = await repository.findOne({ where: { id } });
      if (!target) {
        await repository.delete(id);
        return;
      }
      await repository.delete(id);
      if (target.isDefault) {
        const remaining = await repository.find({ where: { providerName: target.providerName }, order: { createdAt: 'ASC' } });
        const nextDefault = remaining.find((item) => item.status === 'connected') ?? remaining[0];
        if (nextDefault) {
          await repository.update(nextDefault.id, { isDefault: true });
        }
      }
    });
  }

  private conditionalUpdate(repository: Repository<OAuthConnectionEntity>, id: string, updatedAt: Date, data: Partial<OAuthConnectionEntity>) {
    const sqlite = ['sqlite', 'better-sqlite3'].includes(repository.manager.connection.options.type);
    // SQLite defaults omit fractional seconds; normalize both persisted formats.
    return repository
      .createQueryBuilder()
      .update(OAuthConnectionEntity)
      .set(data)
      .where('id = :id', { id })
      .andWhere(sqlite ? `strftime('%Y-%m-%d %H:%M:%f', "updatedAt") = :revision` : '"updatedAt" = :revision', {
        revision: sqlite ? updatedAt.toISOString().replace('T', ' ').replace('Z', '') : updatedAt,
      })
      .execute();
  }

  private decryptEntity(entity: OAuthConnectionEntity): OAuthConnectionEntity {
    return {
      ...entity,
      accessToken: entity.accessToken ? decryptToken(entity.accessToken) : undefined,
      refreshToken: entity.refreshToken ? decryptToken(entity.refreshToken) : undefined,
      idToken: entity.idToken ? decryptToken(entity.idToken) : undefined,
    };
  }
}
