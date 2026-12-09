import { afterAll, beforeAll, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { HookDotAgentsService } from '@/server/lilka/hooks/application/services/hook-dotagents.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

const hookYaml = (name: string) => `schema: 1
name: ${name}
event: tool_calling_after
scope: project
steps:
  - name: audit
    action:
      kind: command
      argv: ['true']
      cwd: project
      timeout_ms: 1000
      output_limit: 1000
`;

let db: DataSource;
let service: HookDotAgentsService;
let workspace: string;
let projectId: string;
let agentId: string;
let userId: string;
let agentsHome: string;
let previousAgentsHome: string | undefined;

beforeAll(async () => {
  db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [LILKA_SQLITE_ENTITIES] }).initialize();
  workspace = await realpath(await mkdtemp(join(tmpdir(), 'lilka-hook-owner-write-')));
  agentsHome = await mkdtemp(join(tmpdir(), 'lilka-hook-owner-home-'));
  previousAgentsHome = process.env.LILKA_AGENTS_HOME;
  process.env.LILKA_AGENTS_HOME = agentsHome;
  userId = randomUUID();
  projectId = randomUUID();
  agentId = randomUUID();
  await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Write project', ownerId: userId, localFolderPath: workspace });
  await db.getRepository(AgentEntity).save({ id: agentId, name: 'Scoped agent', scopeProjectId: projectId });
  service = new HookDotAgentsService(db);
});

afterAll(async () => {
  if (previousAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
  else process.env.LILKA_AGENTS_HOME = previousAgentsHome;
  await db.destroy();
  await rm(workspace, { recursive: true, force: true });
  await rm(agentsHome, { recursive: true, force: true });
});

it('writes hook YAML to the root of every owner scope', async () => {
  const projectPath = await service.writeOwnerHook({ owner: { type: 'project', id: projectId }, name: 'project-hook.yaml', yaml: hookYaml('project-hook') });
  expect(projectPath).toBe(join(workspace, '.agents', 'hooks', 'project-hook.yaml'));
  expect(await readFile(projectPath, 'utf8')).toContain('name: project-hook');

  const agentPath = await service.writeOwnerHook({ owner: { type: 'agent', id: agentId }, name: 'agent-hook.yaml', yaml: hookYaml('agent-hook') });
  expect(agentPath).toBe(join(workspace, '.agents', 'hooks', 'agent-hook.yaml'));

  const userPath = await service.writeOwnerHook({ owner: { type: 'user', id: userId }, name: 'user-hook.yaml', yaml: hookYaml('user-hook') });
  expect(userPath).toBe(join(agentsHome, 'hooks', 'user-hook.yaml'));
  expect(await readFile(userPath, 'utf8')).toContain('name: user-hook');
});

it('rejects an invalid hook document and an unsafe file name', async () => {
  await expect(service.writeOwnerHook({ owner: { type: 'project', id: projectId }, name: 'bad.yaml', yaml: 'not: a hook' })).rejects.toThrow();
  await expect(service.writeOwnerHook({ owner: { type: 'project', id: projectId }, name: '../escape.yaml', yaml: hookYaml('escape') })).rejects.toThrow();
});
