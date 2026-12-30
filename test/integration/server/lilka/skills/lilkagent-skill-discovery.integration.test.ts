import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { DEFAULT_SYSTEM_PROMPT } from '@/server/lilka/agents/outbound/seed/agent-system.prompts';
import { AgentCapabilityResolverService } from '@/server/lilka/messages/domain/services/agent-capability-resolver.service';
import { buildDirectSkillInstructionBlocks } from '@/server/lilka/messages/domain/services/capability-context';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '@/server/lilka/skills/domain/entities/skill-group.entity';
import { SkillCatalogService } from '@/server/lilka/skills/domain/services/skill-catalog.service';
import { SkillValidatorService } from '@/server/lilka/skills/domain/services/skill-validator.service';
import { QuerySkillByIdUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-id.use-case';
import { ReadSkillCatalogFileUseCase } from '@/server/lilka/skills/domain/use-cases/read-skill-catalog-file.use-case';
import { SkillRepositoryAdapter } from '@/server/lilka/skills/outbound/adapters/skill.repository.adapter';
import { LILKA_HARNESS_ENGINEER_SKILL_NAME, LILKA_SPECIALIST_SKILL_NAMES } from '@/server/lilka/skills/outbound/seed/core-skills.seed';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { GLOBAL_LILKAGENT_PROMPT } from '@/server/shared/constants/lilkagent.constants';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';

const projectId = 'project-1' as UUID;
const logger = { debug() {}, warn() {} } as never;
let db: DataSource;

beforeEach(async () => {
  db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [SkillEntity, SkillFileEntity, SkillGroupEntity],
    synchronize: true,
  }).initialize();
});
afterEach(async () => {
  await db.destroy();
});

async function install(name: string, overrides: Partial<SkillEntity> = {}) {
  const skill = await db.manager.save(SkillEntity, { name, description: `About ${name}`, installationOrigin: 'system', ...overrides });
  const file = await db.manager.save(SkillFileEntity, { skill, path: 'SKILL.md', content: `BODY ${skill.id}` });
  return { ...skill, files: [file] };
}

function resolve(attached: SkillEntity[], scopeProjectId: UUID | null = projectId, overrides = {}, activeProjectId = scopeProjectId ?? undefined) {
  const agent = {
    name: 'lilkagent',
    scopeProjectId,
    systemPrompt: scopeProjectId ? DEFAULT_SYSTEM_PROMPT : GLOBAL_LILKAGENT_PROMPT,
    toolCallPermissions: attached.map((skill) => ({ kind: ToolCallPermissionKind.SKILL, skill })),
    ...overrides,
  };
  const resolver = new AgentCapabilityResolverService({ findAgentById: async () => agent } as never, new SkillValidatorService(), db);
  return resolver.resolve('agent' as UUID, activeProjectId);
}

describe('managed lilkagent specialist discovery', () => {
  it('exposes only installed system refs and reads their bodies by ID on demand, including inside a project', async () => {
    const harness = await install(LILKA_HARNESS_ENGINEER_SKILL_NAME);
    const shadow = await install(LILKA_SPECIALIST_SKILL_NAMES[0], { installationOrigin: 'local', originProjectId: projectId });
    const specialists: SkillEntity[] = [];
    for (const name of LILKA_SPECIALIST_SKILL_NAMES) specialists.push(await install(name));
    await install('Unrelated system skill');
    await db.query('PRAGMA query_only = ON');
    const repo = new SkillRepositoryAdapter(logger, db.getRepository(SkillEntity), db.getRepository(SkillFileEntity));
    const catalog = new SkillCatalogService(logger, [], new QuerySkillByIdUseCase(logger, repo, db), undefined as never);
    const reader = new ReadSkillCatalogFileUseCase(logger, catalog);
    const read = { parametersSchema: { type: 'object' }, execute: (args: { ref: string }) => reader.execute(args) };
    const discovery = new ToolDiscoveryService(logger, { get: () => read } as never, { has: () => false } as never, undefined as never);
    for (const [scope, active] of [
      [projectId, projectId],
      [null, projectId],
      [null, undefined],
    ] as const) {
      const { skills, toolPermissions } = await resolve([harness], scope, {}, active);
      expect(toolPermissions).toHaveLength(1);
      expect(skills).toHaveLength(4);
      const blocks = buildDirectSkillInstructionBlocks(skills, { includeSkillMarkdown: true });
      expect(blocks.map((block) => block.content).filter((text) => text.includes('BODY'))).toEqual([expect.stringContaining(`BODY ${harness.id}`)]);
      const refs = skills.flatMap((skill) => [skill.id, skill.name]);
      const run = (name: string, args: Record<string, unknown>) =>
        discovery.execute(name, args, ['search_skills', 'read_skill'], undefined, refs, { attachedSkills: skills });
      const results = await run('search_skills', {});
      for (const skill of specialists) {
        expect(results).toContainEqual(expect.objectContaining({ ref: skill.id, name: skill.name, description: skill.description }));
        const block = blocks.find((item) => item.source === `skill:${skill.id}`)?.content;
        expect(block).toContain(skill.description);
        expect(block).toContain(`"read_skill", args: { ref: "${skill.id}"`);
        expect(await run('read_skill', { ref: skill.id })).toMatchObject({ content: `BODY ${skill.id}` });
      }
      expect(await run('read_skill', { ref: shadow.id })).toMatchObject({ code: 'SKILL_PERMISSION_DENIED' });
    }
  });

  it('respects custom prompts, other agents, revoked grants and non-system harnesses', async () => {
    const harness = await install(LILKA_HARNESS_ENGINEER_SKILL_NAME);
    await install(LILKA_SPECIALIST_SKILL_NAMES[0]);
    expect((await resolve([])).skills).toEqual([]);
    expect((await resolve([harness], projectId, { name: 'another' })).skills).toEqual([harness]);
    expect((await resolve([harness], projectId, { systemPrompt: `${DEFAULT_SYSTEM_PROMPT}\nCustom` })).skills).toEqual([harness]);
    expect((await resolve([harness], null, { systemPrompt: `${GLOBAL_LILKAGENT_PROMPT}\nCustom` })).skills).toEqual([harness]);
    const local = { ...harness, installationOrigin: 'local' as const, originProjectId: projectId };
    expect((await resolve([local])).skills).toEqual([local]);
  });

  it('keeps explicit overrides intact, deduplicates older grants and excludes clones and plugins', async () => {
    const harness = await install(LILKA_HARNESS_ENGINEER_SKILL_NAME);
    const [first, second, third] = LILKA_SPECIALIST_SKILL_NAMES;
    const direct = await install(first);
    const local = await install(second, { installationOrigin: 'local', originProjectId: projectId });
    await install(second);
    await install(third, { clonedFromSkillId: direct.id });
    await install(third, { originCapabilityId: 'plugin' });
    await install(third, { installationOrigin: 'downloaded' });
    const blocked = await install(third);
    await db.query('CREATE TABLE memory_skill_source_review(skill_id TEXT)');
    await db.query('INSERT INTO memory_skill_source_review VALUES (?)', [blocked.id]);
    const { skills } = await resolve([harness, direct, local]);
    expect(skills).toEqual([harness, { ...direct, files: [], discoveryOnly: true }, local]);
    expect(direct.files).toHaveLength(1);
    expect((await resolve([direct], projectId, { name: 'custom' })).skills).toEqual([direct]);
  });
});
