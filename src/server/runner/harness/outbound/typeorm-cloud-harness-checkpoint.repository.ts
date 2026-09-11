import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CloudHarnessCheckpointEntity } from '../domain/entities/cloud-harness-checkpoint.entity';
import {
  CloudHarnessCheckpointRepository,
  type SaveCloudHarnessCheckpointInput,
} from '../domain/repositories/cloud-harness-checkpoint.repository';

@Injectable()
export class TypeOrmCloudHarnessCheckpointRepository extends CloudHarnessCheckpointRepository {
  constructor(@InjectRepository(CloudHarnessCheckpointEntity) private readonly checkpoints: Repository<CloudHarnessCheckpointEntity>) {
    super();
  }

  async save(input: SaveCloudHarnessCheckpointInput): Promise<CloudHarnessCheckpointEntity> {
    return this.checkpoints.save(
      this.checkpoints.create({
        sessionId: input.sessionId,
        stepId: input.stepId,
        payload: input.payload,
      }),
    );
  }

  async listBySessionId(sessionId: string): Promise<CloudHarnessCheckpointEntity[]> {
    return this.checkpoints.find({ where: { sessionId }, order: { createdAt: 'ASC' } });
  }
}
