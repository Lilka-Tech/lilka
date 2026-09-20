import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { HarnessCheckpointService } from '@/server/lilka/harness/application/services/harness-checkpoint.service';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '../repositories/improvement-proposal.repository';
import { type ImprovementApplyResult, ImprovementProposalApplierService } from '../services/improvement-proposal-applier.service';
import { QueryImprovementProposalByIdUseCase } from './query-improvement-proposal-by-id.use-case';

export type ApplyImprovementProposalResult = {
  proposal: ImprovementProposalEntity;
  applyResult: ImprovementApplyResult;
};

@Injectable()
export class ApplyImprovementProposalUseCase {
  constructor(
    private readonly queryByIdUseCase: QueryImprovementProposalByIdUseCase,
    private readonly repository: ImprovementProposalRepository,
    private readonly applier: ImprovementProposalApplierService,
    private readonly moduleRef: ModuleRef,
    @Optional() @InjectDataSource() private readonly database?: DataSource,
  ) {}

  async execute(id: string): Promise<ApplyImprovementProposalResult> {
    return this.database ? serializeDataSourceWrite(this.database, () => this.applyOnce(id)) : this.applyOnce(id);
  }

  private async applyOnce(id: string): Promise<ApplyImprovementProposalResult> {
    const proposal = await this.queryByIdUseCase.execute(id);
    if (proposal.status !== ImprovementProposalStatus.PENDING) {
      throw new BadRequestException(`Proposal ${id} is already ${proposal.status}`);
    }

    const applyResult = await this.applier.apply(proposal);
    const updated = await this.repository.updateStatus(id, ImprovementProposalStatus.APPLIED);

    // Journal the completed improvement to the project's Git-owned Harness so
    // improvement history travels with a shared `.lilka`. Best-effort: a journal
    // failure must never fail a successfully applied improvement.
    try {
      await this.moduleRef.get(HarnessCheckpointService, { strict: false })?.improvementCompleted(updated);
    } catch {
      // ignore: sharing may be disabled, harness unconfigured, or module absent
    }

    return { proposal: updated, applyResult };
  }
}
