import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { KnowledgeBaseEntity } from '../../domain/entities/knowledge-base.entity';
import { KnowledgeBaseRepository } from '../../domain/repositories/knowledge-base.repository';

@Injectable()
export class TypeOrmKnowledgeBaseRepository extends KnowledgeBaseRepository {
  constructor(
    @InjectRepository(KnowledgeBaseEntity)
    private readonly repo: Repository<KnowledgeBaseEntity>,
  ) {
    super();
  }

  async save(knowledgeBase: Partial<KnowledgeBaseEntity>): Promise<KnowledgeBaseEntity> {
    const entity = this.repo.create(knowledgeBase);
    return this.repo.save(entity);
  }

  async findAll(): Promise<KnowledgeBaseEntity[]> {
    return this.repo.find();
  }
}
