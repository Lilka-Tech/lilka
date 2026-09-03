import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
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

  async updateTokens(id: string, accessToken: string, refreshToken: string, expiresAt?: Date, idToken?: string): Promise<void> {
    await this.repo.update(id, {
      accessToken: encryptToken(accessToken),
      refreshToken: encryptToken(refreshToken),
      ...(idToken ? { idToken: encryptToken(idToken) } : {}),
      tokenExpiresAt: expiresAt,
      status: 'connected' as OAuthConnectionStatus,
    });
  }

  async updateStatus(id: string, status: OAuthConnectionStatus): Promise<void> {
    await this.repo.update(id, { status });
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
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
