import { afterAll, beforeAll, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { PromptDirectiveResolverService } from '@/server/lilka/messages/domain/services/prompt-directive-resolver.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { createTestApp, modules } from './setup';

let app: any;
let root: string;
let project: ProjectEntity;
let database: DataSource;
let resolver: PromptDirectiveResolverService;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'lilka-prompt-boundary-'));
  await mkdir(join(root, 'a'));
  await mkdir(join(root, 'b'));
  await writeFile(join(root, 'a', 'inside.txt'), 'OWNED_INSIDE');
  await writeFile(join(root, 'b', 'outside.txt'), 'FOREIGN_SENTINEL');
  await symlink(join(root, 'b', 'outside.txt'), join(root, 'a', 'escape.txt'));
  ({ app } = await createTestApp([modules.messages]));
  database = app.get(DataSource);
  resolver = app.get(PromptDirectiveResolverService);
  project = await database.getRepository(ProjectEntity).save({ name: 'Prompt boundary', localFolderPath: join(root, 'a') });
}, 30_000);
afterAll(async () => {
  await app?.close();
  if (root) await rm(root, { recursive: true, force: true });
});
it('rejects external files and symlink escapes in user input and command templates', async () => {
  for (const file of [join(root, 'b', 'outside.txt'), join(root, 'a', 'escape.txt')]) {
    await expect(resolver.resolve('Read @' + file, project.id as never)).rejects.toThrow('boundary');
    const command = await database
      .getRepository(CommandEntity)
      .save({ projectId: project.id, name: 'boundary-' + crypto.randomUUID(), description: 'Boundary', inputTemplate: 'Read @' + file + ' {{input}}' });
    await expect(resolver.resolve('/' + command.name + ' input', project.id as never, command.id as never, 'harness')).rejects.toThrow('boundary');
  }
});
it('resolves internal relative and absolute mentions using the project folder', async () => {
  for (const path of ['inside.txt', join(root, 'a', 'inside.txt')]) {
    const result = await resolver.resolve('Read @' + path, project.id as never);
    expect(result.parts).toHaveLength(1);
    expect(result.parts[0]).toMatchObject({ textPreview: 'OWNED_INSIDE' });
  }
});
it('fails explicitly when a project has no folder or no longer exists', async () => {
  const missingFolder = await database.getRepository(ProjectEntity).save({ name: 'No folder' });
  for (const id of [missingFolder.id, crypto.randomUUID()]) {
    await expect(resolver.resolve('Read @' + join(root, 'a', 'inside.txt'), id as never)).rejects.toThrow('project');
  }
});

it('uses installed skills globally but refuses ambiguous names', async () => {
  const foreignProject = await database.getRepository(ProjectEntity).save({ name: 'Skill origin', localFolderPath: join(root, 'b') });
  const name = 'GlobalSkill' + Date.now();
  const skill = await database.getRepository(SkillEntity).save({ name, description: 'Provenance is not ownership', originProjectId: foreignProject.id });
  await database.getRepository(SkillFileEntity).save({ skill, path: 'SKILL.md', content: 'GLOBAL_SKILL_SENTINEL' });
  for (const projectId of [project.id, undefined]) {
    const result = await resolver.resolve('Use //' + name, projectId as never);
    expect(result.explicitSkills.map((entry) => entry.id)).toEqual([skill.id]);
    expect(JSON.stringify(result.parts)).toContain('GLOBAL_SKILL_SENTINEL');
  }
  const command = await database
    .getRepository(CommandEntity)
    .save({ projectId: project.id, name: 'skill-' + crypto.randomUUID(), description: 'Global skill', inputTemplate: '//' + name + ' {{input}}' });
  const expanded = await resolver.resolve('/' + command.name + ' input', project.id as never, command.id as never, 'harness');
  expect(expanded.explicitSkills.map((entry) => entry.id)).toEqual([skill.id]);
  await database.getRepository(SkillEntity).save({ name, description: 'Ambiguous duplicate', originProjectId: project.id });
  await expect(resolver.resolve('Use //' + name, project.id as never)).rejects.toThrow('ambiguous');
});
