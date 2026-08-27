import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type QueryDeepPartialEntity, Repository } from 'typeorm';
import { WorkspaceReconciliationRequestEntity } from '../entities/workspace-reconciliation-request.entity';

@Injectable()
export class WorkspaceReconciliationRequestRepository {
  constructor(@InjectRepository(WorkspaceReconciliationRequestEntity) private readonly repository: Repository<WorkspaceReconciliationRequestEntity>) {}
  create(input: Partial<WorkspaceReconciliationRequestEntity>) {
    return this.repository.save(this.repository.create(input));
  }
  findPending() {
    return this.repository.find({ where: { status: 'pending' }, order: { createdAt: 'ASC' } });
  }
  findByLineageIds(lineageIds: string[]) {
    return lineageIds.length ? this.repository.find({ where: { lineageId: In(lineageIds) }, order: { createdAt: 'DESC' } }) : Promise.resolve([]);
  }
  findById(id: string) {
    return this.repository.findOne({ where: { id } });
  }
  async findOpenForSession(sessionId: string) {
    return this.repository
      .createQueryBuilder('request')
      .where('request.sessionId = :sessionId', { sessionId })
      .andWhere('request.status IN (:...statuses)', { statuses: ['pending', 'running'] })
      .getOne();
  }
  async update(id: string, input: Partial<WorkspaceReconciliationRequestEntity>) {
    await this.repository.update(id, input as QueryDeepPartialEntity<WorkspaceReconciliationRequestEntity>);
    return this.findById(id);
  }
}
