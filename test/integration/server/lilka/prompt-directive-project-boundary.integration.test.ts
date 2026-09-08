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

it('rejects another project skill in template/input but preserves own and global skills', async () => {
  const foreignProject = await database.getRepository(ProjectEntity).save({ name: 'Foreign skill owner', localFolderPath: join(root, 'b') });
  const name = 'BoundarySkill' + Date.now();
  const foreign = await database.getRepository(SkillEntity).save({ name, description: 'Owned foreign skill fixture', originProjectId: foreignProject.id });
  await database.getRepository(SkillFileEntity).save({ skill: foreign, path: 'SKILL.md', content: 'FOREIGN_SKILL_SENTINEL' });
  for (const projectId of [project.id, undefined]) await expect(resolver.resolve('Use //' + name, projectId as never)).rejects.toThrow('active project');
  const command = await database
    .getRepository(CommandEntity)
    .save({ projectId: project.id, name: 'skill-' + crypto.randomUUID(), description: 'Skill boundary', inputTemplate: '//' + name + ' {{input}}' });
  await expect(resolver.resolve('/' + command.name + ' input', project.id as never, command.id as never, 'harness')).rejects.toThrow('active project');
  const global = await database.getRepository(SkillEntity).save({ name: 'Global' + name, description: 'Owned global skill fixture' });
  await database.getRepository(SkillFileEntity).save({ skill: global, path: 'SKILL.md', content: 'GLOBAL_SKILL_CONTENT' });
  const own = await database.getRepository(SkillEntity).save({ name, description: 'Owned local skill fixture', originProjectId: project.id });
  await database.getRepository(SkillFileEntity).save({ skill: own, path: 'SKILL.md', content: 'OWN_SKILL_CONTENT' });
  const globalAlias = await database.getRepository(SkillEntity).save({ name, description: 'Owned global alias fixture' });
  await database.getRepository(SkillFileEntity).save({ skill: globalAlias, path: 'SKILL.md', content: 'GLOBAL_ALIAS_CONTENT' });
  const result = await resolver.resolve('Use //' + name + ' //' + global.name, project.id as never);
  expect(result.explicitSkills.map((skill) => skill.id)).toEqual([own.id, global.id]);
  expect(JSON.stringify(result.parts)).not.toContain('FOREIGN_SKILL_SENTINEL');
  expect(JSON.stringify(result.parts)).toContain('OWN_SKILL_CONTENT');
  expect(JSON.stringify(result.parts)).toContain('GLOBAL_SKILL_CONTENT');
  const withoutProject = await resolver.resolve('Use //' + name);
  expect(withoutProject.explicitSkills.map((skill) => skill.id)).toEqual([globalAlias.id]);
  expect(JSON.stringify(withoutProject.parts)).not.toContain('FOREIGN_SKILL_SENTINEL');
  expect((await resolver.resolve('//Unknown' + name, project.id as never)).prompt).toBe('//Unknown' + name);
});
