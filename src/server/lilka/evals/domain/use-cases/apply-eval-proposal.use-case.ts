import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { HarnessCheckpointService } from '@/server/lilka/harness/application/services/harness-checkpoint.service';
import { EvalProposalStatus } from '@/server/shared/enums/evals/eval-proposal-status.enum';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { EvalProposalEntity } from '../entities/eval-proposal.entity';
import { EvalProposalRepository } from '../repositories/eval-proposal.repository';
import { type EvalApplyResult, EvalProposalApplierService } from '../services/eval-proposal-applier.service';
import { QueryEvalProposalByIdUseCase } from './query-eval-proposal-by-id.use-case';

export type ApplyEvalProposalResult = {
  proposal: EvalProposalEntity;
  applyResult: EvalApplyResult;
};

@Injectable()
export class ApplyEvalProposalUseCase {
  constructor(
    private readonly queryByIdUseCase: QueryEvalProposalByIdUseCase,
    private readonly repository: EvalProposalRepository,
    private readonly applier: EvalProposalApplierService,
    private readonly moduleRef: ModuleRef,
    @Optional() @InjectDataSource() private readonly database?: DataSource,
  ) {}

  async execute(id: string): Promise<ApplyEvalProposalResult> {
    return this.database ? serializeDataSourceWrite(this.database, () => this.applyOnce(id)) : this.applyOnce(id);
  }

  private async applyOnce(id: string): Promise<ApplyEvalProposalResult> {
    const proposal = await this.queryByIdUseCase.execute(id);
    if (proposal.status !== EvalProposalStatus.PENDING) {
      throw new BadRequestException(`Proposal ${id} is already ${proposal.status}`);
    }

    const applyResult = await this.applier.apply(proposal);
    const updated = await this.repository.updateStatus(id, EvalProposalStatus.APPLIED);

    // Journal the completed improvement to the project's Git-owned Harness so
    // improvement history travels with a shared `.lilka`. Best-effort: a journal
    // failure must never fail a successfully applied improvement.
    try {
      await this.moduleRef.get(HarnessCheckpointService, { strict: false })?.evalProposalCompleted(updated);
    } catch {
      // ignore: sharing may be disabled, harness unconfigured, or module absent
    }

    return { proposal: updated, applyResult };
  }
}
