import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { AgencyGraphTopologyService } from '@/server/lilka/steps/domain/services/agency-graph-topology.service';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { agencyImprovementVersion } from './improvement-target-version';

const GraphSchema = z
  .object({
    entryStepId: z.string().uuid(),
    steps: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            name: z.string().min(1).max(200),
            description: z.string().max(20000).nullable(),
            agentId: z.string().uuid().nullable(),
            stepKind: z.enum(['normal', 'quality_gate', 'final', 'fail']),
            allowedNextStepIds: z.array(z.string().uuid()).max(20),
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict();

/** A reviewed flat graph is committed together, not as disconnected create-step calls. */
@Injectable()
export class LearningAgencyGraphService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly access: MemoryEngineAccessService,
  ) {}
  async apply(input: { projectId: string; agencyId: string; expectedVersion: string; graph: unknown; expectedPrincipal?: string; operationId?: string }) {
    const graph = GraphSchema.parse(input.graph);
    const authorization = await this.access.resolve(
      { scopeType: MemoryStoreScopeType.PROJECT, projectId: input.projectId, expectedPrincipal: input.expectedPrincipal },
      true,
    );
    return runSerializedTransaction(this.db, async (manager) => {
      const agency = await manager
        .getRepository(AgencyEntity)
        .findOne({ where: { id: input.agencyId as never, projectId: input.projectId as never }, relations: { steps: true } });
      if (!agency) throw new BadRequestException('Agency does not belong to the reviewed project');
      await manager.query(
        'CREATE TABLE IF NOT EXISTS learning_agency_graph_effects (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, agency_id TEXT NOT NULL, digest TEXT NOT NULL, payload TEXT NOT NULL)',
      );
      const digest = createHash('sha256')
        .update(JSON.stringify({ expectedVersion: input.expectedVersion, graph }))
        .digest('hex');
      if (input.operationId) {
        const [previous] = await manager.query('SELECT * FROM learning_agency_graph_effects WHERE id=?', [input.operationId]);
        if (previous) {
          const effect = JSON.parse(previous.payload);
          if (
            previous.project_id !== input.projectId ||
            previous.agency_id !== input.agencyId ||
            previous.digest !== digest ||
            agencyImprovementVersion(agency) !== effect.afterVersion
          )
            throw new ConflictException('Applied graph changed; reconcile its checkpoint');
          return { agencyId: agency.id, steps: graph.steps.length, entryStepId: graph.entryStepId, validated: true, reconciled: true };
        }
      }
      if (agencyImprovementVersion(agency) !== input.expectedVersion) throw new ConflictException('Agency changed since graph review');
      if (agency.steps.some((step) => step.parentId || step.subAgencyId))
        throw new BadRequestException('Nested graph replacement requires an explicit nested graph review');
      const ids = new Set(graph.steps.map((step) => step.id));
      if (ids.size !== graph.steps.length) throw new BadRequestException('Duplicate graph step');
      for (const previous of agency.steps) {
        const next = graph.steps.find((step) => step.id === previous.id);
        if (
          !next ||
          next.stepKind !== previous.stepKind ||
          next.agentId !== (previous.agentId ?? null) ||
          !(next.description ?? '').includes(previous.description ?? '')
        )
          throw new BadRequestException('Reviewed graph must preserve existing responsibilities and instructions');
      }
      for (const step of graph.steps) {
        if (step.allowedNextStepIds.some((id) => !ids.has(id)) || new Set(step.allowedNextStepIds).size !== step.allowedNextStepIds.length)
          throw new BadRequestException('Graph contains an invalid or duplicate route');
        if (step.stepKind === 'final' || step.stepKind === 'fail') {
          if (step.allowedNextStepIds.length) throw new BadRequestException('Terminal step cannot continue');
        } else if (!step.agentId) throw new BadRequestException('Executable graph step requires an agent');
        if (step.agentId && !(await manager.getRepository(AgentEntity).findOneBy({ id: step.agentId as never, scopeProjectId: input.projectId as never })))
          throw new BadRequestException('Graph agent belongs to another project');
        const persisted = await manager.getRepository(StepEntity).findOneBy({ id: step.id as never });
        if (persisted && persisted.agencyId !== agency.id) throw new BadRequestException('Graph step belongs to another agency');
      }
      const visiting = new Set<string>(),
        visited = new Set<string>();
      const walk = (id: string) => {
        if (visiting.has(id)) throw new BadRequestException('Reviewed learning graph cannot introduce a cycle');
        if (visited.has(id)) return;
        visiting.add(id);
        for (const next of graph.steps.find((step) => step.id === id)!.allowedNextStepIds) walk(next);
        visiting.delete(id);
        visited.add(id);
      };
      if (!ids.has(graph.entryStepId)) throw new BadRequestException('Graph entry does not exist');
      walk(graph.entryStepId);
      if (visited.size !== graph.steps.length) throw new BadRequestException('Graph contains unreachable steps');
      // nestjs-doctor-ignore-next-line architecture/no-manual-instantiation
      new AgencyGraphTopologyService().validate({ ...agency, entryStepId: graph.entryStepId, steps: graph.steps });
      await this.access.resolve({ scopeType: MemoryStoreScopeType.PROJECT, projectId: input.projectId, expectedPrincipal: authorization.principalId }, true);
      for (const step of graph.steps) {
        await manager.getRepository(StepEntity).save({ ...step, id: step.id as never, agencyId: agency.id, agentId: step.agentId as never });
      }
      await manager.getRepository(AgencyEntity).update(agency.id, { entryStepId: graph.entryStepId as never });
      const after = await manager.getRepository(AgencyEntity).findOneOrFail({ where: { id: agency.id }, relations: { steps: true } });
      if (input.operationId)
        await manager.query('INSERT INTO learning_agency_graph_effects VALUES (?,?,?,?,?)', [
          input.operationId,
          input.projectId,
          input.agencyId,
          digest,
          JSON.stringify({
            before: agency,
            after,
            afterVersion: agencyImprovementVersion(after),
            principalId: authorization.principalId,
            appliedAt: new Date().toISOString(),
          }),
        ]);
      return { agencyId: agency.id, steps: graph.steps.length, entryStepId: graph.entryStepId, validated: true };
    });
  }
}
