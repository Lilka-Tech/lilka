import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type DeepPartial, Repository } from 'typeorm';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { RecordingEntity } from '../entities/recording.entity';

@Injectable()
export class RecordingRepository {
  constructor(
    @InjectRepository(RecordingEntity)
    private readonly repository: Repository<RecordingEntity>,
  ) {}

  async findByProjectId(projectId: string): Promise<RecordingEntity[]> {
    return this.repository.find({
      where: { projectId },
      order: { createdAt: 'DESC' },
    });
  }

  async findById(id: string): Promise<RecordingEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  async create(data: DeepPartial<RecordingEntity>): Promise<RecordingEntity> {
    return runSerializedRepositoryWrite(this.repository, () => this.repository.save(this.repository.create(data)));
  }

  async deleteById(id: string): Promise<void> {
    await runSerializedRepositoryWrite(this.repository, () => this.repository.delete(id));
  }
}
