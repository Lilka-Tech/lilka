import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { OAuthConnectionEntity, type OAuthConnectionStatus } from '../../domain/entities/oauth-connection.entity';
import { OAuthConnectionCreateData, OAuthConnectionsRepository } from '../../domain/repositories/oauth-connections.repository';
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
    const results = await this.repo.find();
    return results.map((r) => this.decryptEntity(r));
  }

  async findByProvider(providerName: string): Promise<OAuthConnectionEntity | null> {
    const result = await this.repo.findOne({ where: { providerName } });
    return result ? this.decryptEntity(result) : null;
  }

  async findById(id: string): Promise<OAuthConnectionEntity | null> {
    const result = await this.repo.findOne({ where: { id } });
    return result ? this.decryptEntity(result) : null;
  }

  async create(data: OAuthConnectionCreateData): Promise<OAuthConnectionEntity> {
    this.logger.info(`creating oauth connection for ${data.providerName}`);
    const entity = this.repo.create({
      ...data,
      accessToken: data.accessToken ? encryptToken(data.accessToken) : undefined,
      refreshToken: data.refreshToken ? encryptToken(data.refreshToken) : undefined,
      idToken: data.idToken ? encryptToken(data.idToken) : undefined,
      status: 'connected' as OAuthConnectionStatus,
    });
    const saved = await this.repo.save(entity);
    return this.decryptEntity(saved);
  }

  async promote(data: OAuthConnectionCreateData, previous: { id: string; updatedAt: Date } | null): Promise<OAuthConnectionEntity> {
    return runSerializedTransaction(this.repo.manager.connection, async (manager) => {
      const repository = manager.getRepository(OAuthConnectionEntity);
      const current = await repository.findOne({ where: { providerName: data.providerName } });
      if (previous ? !current || current.id !== previous.id || current.updatedAt.getTime() !== previous.updatedAt.getTime() : Boolean(current)) {
        throw new Error('OAuth connection changed during validation. Restart the connection flow.');
      }
      const candidate = repository.create({
        ...(current ? { id: current.id, createdAt: current.createdAt } : {}),
        ...data,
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
    await this.repo.delete(id);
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
