import type { UserEntity } from '../entities/user.entity';

export abstract class UserRepository {
  abstract findByExternalIdentity(externalIdentity: string): Promise<UserEntity | null>;
  abstract findById(id: string): Promise<UserEntity | null>;
  abstract create(data: Partial<UserEntity>): UserEntity;
  abstract save(user: UserEntity): Promise<UserEntity>;
  abstract updateMemoryIfRevision(id: string, expectedRevision: number, snapshot: Record<string, unknown>): Promise<boolean>;
}
