import { mkdir, mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { LinkAgentToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agent-to-project.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';

/** Actual public conversation route, SQLite, HTTP decision codec and a bounded filesystem read. */
export async function seedClosedBrowserAgent(app: INestApplication) {
  const db = app.get(DataSource);
  const project = (await db.getRepository(ProjectEntity).find())[0]!;
  const root = await mkdtemp(join(tmpdir(), 'lilka-closed-browser-'));
  await mkdir(join(root, 'regression-target'));
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as any;
      return Response.json({
        answers: Object.fromEntries(
          Object.entries(body.questions).map(([id, question]: [string, any]) => {
            if (question.type === 'noul') return [id, { type: 'noul', noul: 1, confidence: 1 }];
            const ids = Object.keys(question.criteria);
            const selected = ids.find((value) => value !== 'ABSTAIN' && value !== 'DONE') ?? 'DONE';
            return [
              id,
              {
                type: 'choice',
                choice: selected,
                probabilities: Object.fromEntries(ids.map((value) => [value, value === selected ? 1 : 0])),
                confidence: 1,
              },
            ];
          }),
        ),
      });
    },
  });
  const decision = await db.getRepository(DecisionModelEntity).save({
    name: 'Browser local typed decision',
    backendKind: DecisionBackendKind.LAYA,
    externalModelId: 'laya-browser',
    config: {
      backend: 'laya',
      endpoint: `http://127.0.0.1:${server.port}/v1/systemone`,
    },
  });
  const definition = {
    name: 'find_input_folder',
    description: 'Read a named directory in the test project',
    readOnly: true,
    group: 'filesystem',
    parametersSchema: {
      type: 'object',
      properties: { folder: { type: 'string', enum: ['regression-target'] } },
      required: ['folder'],
      additionalProperties: false,
    },
    async execute({ folder }: { folder: string }) {
      if (folder !== 'regression-target') throw new Error('outside_project');
      const path = join(root, folder);
      return { path, directory: (await stat(path)).isDirectory() };
    },
  };
  app.get(ToolRegistryContract).register(definition.name, definition as never);
  const tool = await db.getRepository(ToolEntity).save({
    name: definition.name,
    description: definition.description,
    source: 'internal',
    parametersSchema: definition.parametersSchema,
  });
  const agent = await db.getRepository(AgentEntity).save({
    name: 'Closed Browser Agent',
    type: AgentType.LLM,
    scopeType: AgentScopeType.PROJECT,
    scopeProjectId: project.id,
    cognitivePolicy: CognitivePolicySchema.parse({
      version: 1,
      controller: 'closed',
      toolFilter: { allowed: [definition.name] },
      routes: { loop: { engines: [{ kind: 'decision', id: decision.id }] } },
    }),
  });
  await db.getRepository(ToolCallPermissionEntity).save({
    agentId: agent.id,
    kind: ToolCallPermissionKind.TOOL,
    toolId: tool.id,
  });
  await app.get(LinkAgentToProjectUseCase).execute({ projectId: project.id, agentId: agent.id });
  return { agent, project, server, root };
}
