import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../../domain/entities/agent.entity';
import { DecisionEngineEntity } from '../../domain/entities/decision-engine.entity';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';

const EngineSchema = z.object({
  id: UuidSchema,
  name: z.string(),
  description: z.string(),
  projectId: UuidSchema.nullable(),
  isDefault: z.boolean(),
  revision: z.number().int(),
  graph: DecisionGraphV1Schema,
});
const ProjectInput = z.object({ projectId: UuidSchema });
const CreateInput = ProjectInput.extend({ name: z.string().trim().min(1).max(160), description: z.string().max(2_000).default('') });
const UpdateInput = z.object({ id: UuidSchema, projectId: UuidSchema, expectedRevision: z.number().int().min(1), name: z.string().trim().min(1).max(160), description: z.string().max(2_000), graph: DecisionGraphV1Schema });

@Injectable()
@Router()
export class DecisionEngineRouter {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @Query({ input: ProjectInput, output: z.array(EngineSchema) })
  async list(@Input() input: z.infer<typeof ProjectInput>) {
    const engines = await this.dataSource.getRepository(DecisionEngineEntity).find();
    return engines.filter((engine) => engine.projectId === null || engine.projectId === input.projectId).sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
  }

  @Mutation({ input: CreateInput, output: EngineSchema })
  async create(@Input() input: z.infer<typeof CreateInput>) {
    return runSerializedTransaction(this.dataSource, async (manager) => manager.getRepository(DecisionEngineEntity).save({
      name: input.name,
      description: input.description,
      projectId: input.projectId,
      isDefault: false,
      revision: 1,
      graph: createSystemOneGraphPreset(),
    }));
  }

  @Mutation({ input: UpdateInput, output: EngineSchema })
  async update(@Input() input: z.infer<typeof UpdateInput>) {
    return runSerializedTransaction(this.dataSource, async (manager) => {
      const repository = manager.getRepository(DecisionEngineEntity);
      const engine = await repository.findOneBy({ id: input.id });
      if (!engine || (engine.projectId !== null && engine.projectId !== input.projectId)) throw new TRPCError({ code: 'NOT_FOUND', message: 'Engine não encontrada neste projeto' });
      if (engine.revision !== input.expectedRevision) throw new TRPCError({ code: 'CONFLICT', message: 'A engine foi alterada. Recarregue antes de salvar.' });
      if (engine.isDefault) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Duplique a engine padrão para personalizar o fluxo.' });
      engine.name = input.name;
      engine.description = input.description;
      engine.graph = { ...input.graph, revision: engine.graph.revision + 1 };
      engine.revision += 1;
      const saved = await repository.save(engine);
      const agents = await manager.getRepository(AgentEntity).findBy({ decisionEngineId: engine.id as UUID });
      for (const agent of agents) {
        agent.decisionGraph = structuredClone(saved.graph);
        await manager.getRepository(AgentEntity).save(agent);
      }
      return saved;
    });
  }

  @Mutation({ input: z.object({ id: UuidSchema, projectId: UuidSchema }), output: z.object({ deleted: z.boolean() }) })
  async remove(@Input() input: { id: string; projectId: string }) {
    return runSerializedTransaction(this.dataSource, async (manager) => {
      const engines = manager.getRepository(DecisionEngineEntity);
      const engine = await engines.findOneBy({ id: input.id });
      if (!engine || engine.projectId !== input.projectId) throw new TRPCError({ code: 'NOT_FOUND', message: 'Engine não encontrada neste projeto' });
      const agents = await manager.getRepository(AgentEntity).countBy({ decisionEngineId: input.id as UUID });
      if (agents) throw new TRPCError({ code: 'CONFLICT', message: `Esta engine está associada a ${agents} Agent(s). Escolha outra engine antes de excluir.` });
      await engines.delete(input.id);
      return { deleted: true };
    });
  }
}
