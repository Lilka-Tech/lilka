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

  async create(data: {
    name: string;
    mimeType: string;
    size: number;
    filePath: string;
    storagePath?: string;
    sha256?: string;
    userProfileId?: string;
  }): Promise<AttachmentEntity> {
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

  async findByIds(ids: string[], userProfileId?: string): Promise<AttachmentEntity[]> {
    this.logger.info(`input=${JSON.stringify({ count: ids.length, userProfileId })}`);
    if (ids.length === 0) return [];
    const rows = await this.repo
      .createQueryBuilder('attachment')
      .where('attachment.id IN (:...ids)', { ids })
      .andWhere(userProfileId ? '(attachment.userProfileId = :userProfileId OR attachment.userProfileId IS NULL)' : '1=1', { userProfileId })
      .getMany();
    this.logger.info(`completed rows=${rows.length}`);
    return rows;
  }

  async backfillUserProfileId(userProfileId: string): Promise<number> {
    this.logger.info(`input=${JSON.stringify({ userProfileId })}`);
    const result = await this.repo.createQueryBuilder().update(AttachmentEntity).set({ userProfileId }).where('userProfileId IS NULL').execute();
    const affected = result.affected ?? 0;
    this.logger.info(`completed affected=${affected}`);
    return affected;
  }
}
