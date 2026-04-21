import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AttachmentEntity } from '../entities/attachment.entity';

@Injectable()
export class AttachmentRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(AttachmentEntity)
    private readonly repo: Repository<AttachmentEntity>,
  ) {}

  async create(data: { name: string; mimeType: string; size: number; filePath: string }): Promise<AttachmentEntity> {
    this.logger.info(`input=${JSON.stringify({ name: data.name, size: data.size })}`);
    const entity = this.repo.create(data);
    const saved = await this.repo.save(entity);
    this.logger.info('completed');
    return saved;
  }

  async findById(id: string): Promise<AttachmentEntity | null> {
    this.logger.info(`input=${id}`);
    const result = await this.repo.findOne({ where: { id } });
    this.logger.info('completed');
    return result;
  }
}
