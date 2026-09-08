import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { SkillFilesystemContract } from '../contracts/skill-filesystem.contract';
import { SkillEntity } from '../entities/skill.entity';
import { SkillFileEntity } from '../entities/skill-file.entity';
import type { SkillWithFiles } from '../repositories/skill.repository';
import type { SkillCreateData, SkillUpdateData } from '../types/skill.types';
import { SkillFilePathPolicy } from './skill-file-path.policy';

@Injectable()
export class SkillMutationService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly filesystem: SkillFilesystemContract,
  ) {}

  private async change<T>(
    id: string | null,
    operation: (manager: EntityManager, previous: SkillWithFiles | null) => Promise<{ result: T; next: SkillWithFiles | null }>,
  ): Promise<T> {
    return serializeDataSourceWrite(this.dataSource, async () => {
      const runner = this.dataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        const previous = id ? ((await runner.manager.findOne(SkillEntity, { where: { id }, relations: ['files', 'group'] })) as SkillWithFiles | null) : null;
        if (previous?.originCapabilityId) throw new BadRequestException('Plugin-projected skills are read-only; update or remove the source plugin instead');
        const { result, next } = await operation(runner.manager, previous);
        if (!previous && !next) {
          await runner.commitTransaction();
          return result;
        }
        return await this.filesystem.changeSkillDirectory(
          { previousName: previous?.name, reuseIdentical: !previous, nextName: next?.name, files: next?.files ?? [] },
          async () => {
            await runner.commitTransaction();
            return result;
          },
        );
      } catch (error) {
        if (runner.isTransactionActive) await runner.rollbackTransaction();
        throw error;
      } finally {
        await runner.release();
      }
    });
  }

  async create(data: SkillCreateData): Promise<SkillWithFiles> {
    return this.change(null, async (manager) => {
      const name = data.name.trim();
      if (name.length < 3) throw new BadRequestException('Nome precisa ter pelo menos 3 caracteres');
      if (await manager.exists(SkillEntity, { where: { name } })) throw new BadRequestException('Já existe uma skill com este nome');
      const skill = await manager.save(
        SkillEntity,
        manager.create(SkillEntity, {
          name,
          description: data.description,
          promptTemplate: data.content ?? data.promptTemplate ?? `# ${name}\n\n${data.description}\n`,
          groupId: data.groupId,
          installationOrigin: data.installationOrigin ?? 'local',
          originProjectId: data.originProjectId ?? null,
          originCapabilityId: data.originCapabilityId ?? null,
        }),
      );
      const files = new Map<string, string>([
        ['SKILL.md', data.content ?? data.promptTemplate ?? `# ${name}\n\n${data.description}\n`],
        ['manifest.json', JSON.stringify({ name, description: data.description, scripts: [] }, null, 2)],
      ]);
      for (const file of data.files ?? []) files.set(file.path, file.content);
      for (const [path, content] of files) {
        SkillFilePathPolicy.assertSkillFilePath(path);
        await manager.save(SkillFileEntity, manager.create(SkillFileEntity, { path, content, skill: { id: skill.id } }));
      }
      const next = (await manager.findOneOrFail(SkillEntity, { where: { id: skill.id }, relations: ['files', 'group'] })) as SkillWithFiles;
      return { result: next, next };
    });
  }

  async update(data: SkillUpdateData): Promise<SkillWithFiles | null> {
    return this.change(data.id, async (manager, previous) => {
      if (!previous) return { result: null, next: null };
      const name = data.name?.trim() ?? previous.name;
      if (name.length < 3) throw new BadRequestException('Nome precisa ter pelo menos 3 caracteres');
      const collision = await manager.findOne(SkillEntity, { where: { name } });
      if (collision && collision.id !== data.id) throw new BadRequestException('Já existe uma skill com este nome');
      const fields = { ...data, name };
      delete (fields as Partial<SkillUpdateData>).id;
      await manager.update(SkillEntity, data.id, fields);
      const manifest = previous.files.find((file) => file.path === 'manifest.json');
      if (manifest) {
        let value: Record<string, unknown> | undefined;
        try {
          value = JSON.parse(manifest.content);
        } catch {
          /* User-authored non-JSON content remains untouched. */
        }
        if (value && value.name === previous.name)
          await manager.update(SkillFileEntity, manifest.id, {
            content: JSON.stringify({ ...value, name, ...(data.description !== undefined ? { description: data.description } : {}) }, null, 2),
          });
      }
      const next = (await manager.findOneOrFail(SkillEntity, { where: { id: data.id }, relations: ['files', 'group'] })) as SkillWithFiles;
      return { result: next, next };
    });
  }

  async remove(id: string) {
    return this.change(id, async (manager, previous) => ({ result: previous ? await manager.delete(SkillEntity, id) : { affected: 0, raw: [] }, next: null }));
  }

  async changeFile(input: { skillId?: string; fileId?: string; path?: string; content?: string; remove?: boolean }): Promise<SkillFileEntity | null> {
    const existing = input.fileId
      ? await this.dataSource.manager.findOne(SkillFileEntity, { where: { id: input.fileId as UUID }, relations: ['skill'] })
      : null;
    const skillId = input.skillId ?? existing?.skill?.id;
    if (!skillId) {
      if (input.remove) return null;
      throw new NotFoundException('Skill file not found');
    }
    return this.change(skillId, async (manager, previous) => {
      if (!previous) throw new NotFoundException('Skill not found');
      const file = input.fileId ? previous.files.find((item) => item.id === input.fileId) : null;
      if (input.fileId && !file) throw new NotFoundException('Skill file not found');
      const path = input.path ?? file?.path;
      if (!input.remove) {
        if (!path) throw new BadRequestException('File path is required');
        SkillFilePathPolicy.assertSkillFilePath(path);
        if (previous.files.some((item) => item.path === path && item.id !== file?.id)) throw new BadRequestException('Já existe um arquivo com este caminho');
      }
      let result: SkillFileEntity | null = null;
      if (input.remove && file) await manager.delete(SkillFileEntity, file.id);
      else
        result = await manager.save(
          SkillFileEntity,
          manager.create(SkillFileEntity, { ...(file ? { id: file.id } : {}), path, content: input.content ?? file?.content ?? '', skill: { id: skillId } }),
        );
      const next = (await manager.findOneOrFail(SkillEntity, { where: { id: skillId }, relations: ['files', 'group'] })) as SkillWithFiles;
      return { result, next };
    });
  }
}
