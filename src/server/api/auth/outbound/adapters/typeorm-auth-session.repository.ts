import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { AuthSessionEntity } from '../../domain/entities/auth-session.entity';
import { AuthSessionRepository } from '../../domain/repositories/auth-session.repository';

@Injectable()
export class TypeOrmAuthSessionRepository extends AuthSessionRepository {
  constructor(
    @InjectRepository(AuthSessionEntity)
    private readonly repo: Repository<AuthSessionEntity>,
  ) {
    super();
  }

  async createSession(input: { userId: string; tokenHash: string; expiresAt: Date }): Promise<AuthSessionEntity> {
    const entity = this.repo.create({
      userId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
    });
    return this.repo.save(entity);
  }

  async findActiveByTokenHash(tokenHash: string): Promise<AuthSessionEntity | null> {
    return this.repo.findOne({
      where: {
        tokenHash,
        revokedAt: IsNull(),
        expiresAt: MoreThan(new Date()),
      },
      relations: { user: true },
    });
  }

  async revokeSession(id: string, revokedAt: Date): Promise<void> {
    await this.repo.update({ id }, { revokedAt });
  }

  async revokeAllForUser(userId: string, revokedAt: Date): Promise<void> {
    await this.repo.update({ userId, revokedAt: IsNull() }, { revokedAt });
  }
}
