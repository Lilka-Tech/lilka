import type { SecretShareEntity } from '../entities/secret-share.entity';

export abstract class SecretShareRepository {
  abstract findOneBy(where: Partial<SecretShareEntity>): Promise<SecretShareEntity | null>;
  abstract find(options: { where: Partial<SecretShareEntity>; order: { createdAt: 'ASC' } }): Promise<SecretShareEntity[]>;
  abstract create(values: Partial<SecretShareEntity>): SecretShareEntity;
  abstract save(value: SecretShareEntity): Promise<SecretShareEntity>;
  abstract delete(where: Partial<SecretShareEntity>): Promise<void>;
}
