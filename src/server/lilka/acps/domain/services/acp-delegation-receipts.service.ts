import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { UserSettingsContract } from '@/server/lilka/messages/domain/contracts/user-settings.contract';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { AcpDelegationInvocationEntity } from '../entities/acp-delegation-invocation.entity';
import { activeAcpDelegationInvocations } from './acp-delegation-active';

@Injectable()
export class AcpDelegationReceiptsService {
  constructor(
    private readonly db: DataSource,
    private readonly modules: ModuleRef,
  ) {}
  private async actor(projectId: string, callerId: string): Promise<string> {
    const settings = await this.modules.get(UserSettingsContract, { strict: false }).getOrCreateDefault();
    const principal = settings.activeAccountId ?? settings.id;
    const [project, caller] = await Promise.all([
      this.db.getRepository(ProjectEntity).findOneBy({ id: projectId as never }),
      this.db.getRepository(AgentEntity).findOneBy({ id: callerId as never }),
    ]);
    if (!project || project.ownerId !== principal || caller?.scopeProjectId !== projectId)
      throw new ForbiddenException('Delegation receipts require the current project owner');
    return principal;
  }
  async list(input: { projectId: string; callerId: string; limit?: number; cursor?: string }) {
    const principal = await this.actor(input.projectId, input.callerId);
    const limit = input.limit ?? 25;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new BadRequestException('Invalid receipt page size');
    const args: unknown[] = [input.projectId, principal, input.callerId];
    let after = '';
    if (input.cursor) {
      const [cursor] = await this.db.query('SELECT id,createdAt FROM acp_delegation_invocation WHERE id=? AND projectId=? AND principalId=? AND callerId=?', [
        input.cursor,
        ...args,
      ]);
      if (!cursor) throw new BadRequestException('Receipt cursor is not available in this scope');
      after = ' AND (createdAt>? OR (createdAt=? AND id>?))';
      args.push(cursor.createdAt, cursor.createdAt, cursor.id);
    }
    const rows = await this.db.query<
      Array<{
        id: string;
        runId: string;
        callerId: string;
        targets: string;
        state: string;
        createdAt: string;
        resolutionAudit: string | null;
      }>
    >(
      `SELECT id,runId,callerId,targets,state,createdAt,resolutionAudit FROM acp_delegation_invocation WHERE projectId=? AND principalId=? AND callerId=?${after} ORDER BY createdAt,id LIMIT ?`,
      [...args, limit + 1],
    );
    const page = rows.slice(0, limit);
    if ((await this.actor(input.projectId, input.callerId)) !== principal) throw new ConflictException('Account changed while reading delegation receipts');
    return {
      items: page.map((row) => ({
        ...row,
        targets: JSON.parse(row.targets),
        resolutionAudit: row.resolutionAudit ? JSON.parse(row.resolutionAudit) : null,
        active: activeAcpDelegationInvocations.has(row.id),
      })),
      nextCursor: rows.length > limit ? page.at(-1)!.id : null,
    };
  }
  async closeUnknown(input: { projectId: string; callerId: string; id: string; expectedCreatedAt: string; confirmation: 'close-unknown-without-reexecution' }) {
    if (input.confirmation !== 'close-unknown-without-reexecution') throw new BadRequestException('Explicit closure confirmation required');
    const principal = await this.actor(input.projectId, input.callerId);
    return runSerializedTransaction(this.db, async (manager) => {
      if (activeAcpDelegationInvocations.has(input.id)) throw new ConflictException('This invocation is still active; cancel its parent before reconciling');
      const latest = await this.actor(input.projectId, input.callerId);
      if (latest !== principal) throw new ConflictException('Account changed before receipt closure');
      const audit = {
        resolution: 'closed-outcome-unknown',
        actor: principal,
        closedAt: new Date().toISOString(),
        noReexecutionAuthorized: true,
      };
      const result = {
        success: false,
        code: 'ACP_DELEGATION_RECONCILED_UNKNOWN',
        error: 'Invocation closed with unknown outcome. Closure does not undo effects or authorize re-execution.',
      };
      const updated = await manager
        .createQueryBuilder()
        .update(AcpDelegationInvocationEntity)
        .set({
          state: 'reconciled',
          result: JSON.stringify(result),
          resolutionAudit: audit,
        })
        .where('id=:id AND projectId=:projectId AND principalId=:principal AND callerId=:callerId AND state=:state AND createdAt=:createdAt', {
          id: input.id,
          projectId: input.projectId,
          principal,
          callerId: input.callerId,
          state: 'running',
          createdAt: input.expectedCreatedAt,
        })
        .execute();
      if (updated.affected !== 1) throw new ConflictException('Receipt state changed; refresh before reconciling');
      return {
        id: input.id,
        state: 'reconciled' as const,
        outcome: 'unknown' as const,
        resolutionAudit: audit,
      };
    });
  }
}
