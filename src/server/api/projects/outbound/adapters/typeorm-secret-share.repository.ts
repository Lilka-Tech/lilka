import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { SecretShareEntity } from '../../domain/entities/secret-share.entity';
import { SecretShareRepository } from '../../domain/repositories/secret-share.repository';

@Injectable()
export class TypeOrmSecretShareRepository extends SecretShareRepository {
  constructor(@InjectRepository(SecretShareEntity) private readonly repository: Repository<SecretShareEntity>) {
    super();
  }

  findOneBy(where: Partial<SecretShareEntity>): Promise<SecretShareEntity | null> {
    return this.repository.findOneBy(where);
  }

  find(options: { where: Partial<SecretShareEntity>; order: { createdAt: 'ASC' } }): Promise<SecretShareEntity[]> {
    return this.repository.find(options);
  }

  create(values: Partial<SecretShareEntity>): SecretShareEntity {
    return this.repository.create(values);
  }

  save(value: SecretShareEntity): Promise<SecretShareEntity> {
    return this.repository.save(value);
  }

  async delete(where: Partial<SecretShareEntity>): Promise<void> {
    await this.repository.delete(where);
  }
}
