import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CloudHarnessSessionEntity } from '../domain/entities/cloud-harness-session.entity';
import {
  type BootstrapCloudHarnessSessionInput,
  CloudHarnessSessionRepository,
} from '../domain/repositories/cloud-harness-session.repository';

@Injectable()
export class TypeOrmCloudHarnessSessionRepository extends CloudHarnessSessionRepository {
  constructor(@InjectRepository(CloudHarnessSessionEntity) private readonly sessions: Repository<CloudHarnessSessionEntity>) {
    super();
  }

  async bootstrap(input: BootstrapCloudHarnessSessionInput): Promise<CloudHarnessSessionEntity> {
    const existing = await this.sessions.findOneBy({ runId: input.runId });
    if (existing) {
      existing.workspaceRef = input.workspaceRef;
      existing.status = 'running';
      existing.bundleDigest = input.bundleDigest;
      return this.sessions.save(existing);
    }
    return this.sessions.save(
      this.sessions.create({
        runId: input.runId,
        taskId: input.taskId,
        projectId: input.projectId,
        bundleDigest: input.bundleDigest,
        workspaceRef: input.workspaceRef,
        status: 'running',
      }),
    );
  }

  async findByRunId(runId: string): Promise<CloudHarnessSessionEntity | null> {
    return this.sessions.findOneBy({ runId });
  }

  async updateStatus(sessionId: string, status: CloudHarnessSessionEntity['status']): Promise<void> {
    await this.sessions.update({ id: sessionId }, { status });
  }
}
