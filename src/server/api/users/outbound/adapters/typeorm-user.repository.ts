import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserEntity } from '../../domain/entities/user.entity';
import { UserRepository } from '../../domain/repositories/user.repository';

@Injectable()
export class TypeOrmUserRepository extends UserRepository {
  constructor(
    @InjectRepository(UserEntity)
    private readonly repo: Repository<UserEntity>,
  ) {
    super();
  }

  async findByExternalIdentity(externalIdentity: string): Promise<UserEntity | null> {
    return this.repo.findOne({ where: { externalIdentity } });
  }

  async findById(id: string): Promise<UserEntity | null> {
    return this.repo.findOne({ where: { id } });
  }

  create(data: Partial<UserEntity>): UserEntity {
    return this.repo.create(data);
  }

  async save(user: UserEntity): Promise<UserEntity> {
    return this.repo.save(user);
  }

  async updateMemoryIfRevision(id: string, expectedRevision: number, snapshot: Record<string, unknown>): Promise<boolean> {
    const result = await this.repo
      .createQueryBuilder()
      .update(UserEntity)
      .set({ memorySnapshot: snapshot as never, memoryRevision: () => '"memoryRevision" + 1' })
      .where('id = :id AND "memoryRevision" = :expectedRevision', { id, expectedRevision })
      .execute();
    return (result.affected ?? 0) === 1;
  }
}
