import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { MarketplaceInstallationEntity } from '@/server/lilka/marketplace-catalog/domain/marketplace-installation.entity';
import { normalizeResourceName, resolveUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { SkillFilesystemContract } from '../contracts/skill-filesystem.contract';
import { SkillEntity } from '../entities/skill.entity';
import { SkillFileEntity } from '../entities/skill-file.entity';
import type { SkillWithFiles } from '../repositories/skill.repository';
import type { SkillCreateData, SkillUpdateData } from '../types/skill.types';
import { SkillFilePathPolicy } from './skill-file-path.policy';
import { skillStorageKey } from './skill-storage-root';

@Injectable()
export class SkillMutationService {
  private static readonly pendingClones = new Map<string, Promise<SkillWithFiles>>();
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly filesystem: SkillFilesystemContract,
  ) {}

  private async change<T>(
    id: string | null | ((manager: EntityManager) => Promise<string | null>),
    operation: (manager: EntityManager, previous: SkillWithFiles | null) => Promise<{ result: T; next: SkillWithFiles | null }>,
  ): Promise<T> {
    return serializeDataSourceWrite(this.dataSource, async () => {
      const runner = this.dataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        const resolvedId = typeof id === 'function' ? await id(runner.manager) : id;
        const previous = resolvedId
          ? ((await runner.manager.findOne(SkillEntity, { where: { id: resolvedId }, relations: ['files', 'group'] })) as SkillWithFiles | null)
          : null;
        if (previous?.originCapabilityId) throw new BadRequestException('Plugin-projected skills are read-only; update or remove the source plugin instead');
        const { result, next } = await operation(runner.manager, previous);
        if (!previous && !next) {
          await runner.commitTransaction();
          return result;
        }
        return await this.filesystem.changeSkillDirectory(
          {
            previousName: previous ? skillStorageKey(previous) : undefined,
            reuseIdentical: !previous,
            nextName: next ? skillStorageKey(next) : undefined,
            files: next?.files ?? [],
          },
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
      const projectId = data.projectId ?? data.originProjectId ?? null;
      await this.assertUniqueName(manager, projectId, name);
      if (data.bindToAgentId && !projectId) throw new BadRequestException('A project-owned skill is required when binding during creation');
      const agent = data.bindToAgentId ? await manager.findOneBy(AgentEntity, { id: data.bindToAgentId as UUID }) : null;
      if (data.bindToAgentId && (!agent || agent.scopeProjectId !== projectId))
        throw new BadRequestException('The target agent must belong to the skill project');
      const skill = await manager.save(
        SkillEntity,
        manager.create(SkillEntity, {
          name,
          description: data.description,
          promptTemplate: data.content ?? data.promptTemplate ?? `# ${name}\n\n${data.description}\n`,
          groupId: data.groupId,
          installationOrigin: data.installationOrigin ?? 'local',
          originProjectId: projectId,
          originCapabilityId: data.originCapabilityId ?? null,
          clonedFromSkillId: data.clonedFromSkillId ?? null,
          clonedFromVersion: data.clonedFromVersion ?? null,
          clonedAt: data.clonedAt ?? null,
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
      this.assertValidPackage([...files].map(([path, content]) => ({ path, content })));
      if (agent) {
        await manager.save(
          ToolCallPermissionEntity,
          manager.create(ToolCallPermissionEntity, {
            agentId: agent.id,
            kind: ToolCallPermissionKind.SKILL,
            skillId: skill.id as UUID,
          }),
        );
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
      await this.assertUniqueName(manager, previous.originProjectId ?? null, name, data.id);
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
        if (value)
          await manager.update(SkillFileEntity, manifest.id, {
            content: JSON.stringify({ ...value, name, ...(data.description !== undefined ? { description: data.description } : {}) }, null, 2),
          });
      }
      const next = (await manager.findOneOrFail(SkillEntity, { where: { id: data.id }, relations: ['files', 'group'] })) as SkillWithFiles;
      return { result: next, next };
    });
  }

  /** Migration-only rename for historical rows that shared the same physical directory. */
  async migrateConflictingName(id: string, name: string): Promise<SkillWithFiles | null> {
    return serializeDataSourceWrite(this.dataSource, async () => {
      const runner = this.dataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        const previous = (await runner.manager.findOne(SkillEntity, { where: { id }, relations: ['files', 'group'] })) as SkillWithFiles | null;
        if (!previous) return null;
        await this.assertUniqueName(runner.manager, previous.originProjectId ?? null, name, id);
        await runner.manager.update(SkillEntity, id, { name });
        const manifest = previous.files.find((file) => file.path === 'manifest.json');
        if (manifest) {
          try {
            const value = JSON.parse(manifest.content) as Record<string, unknown>;
            await runner.manager.update(SkillFileEntity, manifest.id, { content: JSON.stringify({ ...value, name }, null, 2) });
          } catch {
            // Preserve malformed user-authored manifests; validation keeps the package non-executable.
          }
        }
        const next = (await runner.manager.findOneOrFail(SkillEntity, { where: { id }, relations: ['files', 'group'] })) as SkillWithFiles;
        return this.filesystem.changeSkillDirectory({ reuseIdentical: true, nextName: skillStorageKey(next), files: next.files }, async () => {
          await runner.commitTransaction();
          return next;
        });
      } catch (error) {
        if (runner.isTransactionActive) await runner.rollbackTransaction();
        throw error;
      } finally {
        await runner.release();
      }
    });
  }

  validatePortablePackage(files: Array<{ path: string; content: string }>): void {
    this.assertValidPackage(files);
  }

  async withSnapshotFilesystem<T>(
    changes: Array<{ previousName?: string; nextName: string; files: Array<{ path: string; content: string }> }>,
    work: () => Promise<T>,
  ): Promise<T> {
    const apply = (index: number): Promise<T> => {
      if (index >= changes.length) return work();
      const change = changes[index];
      return this.filesystem.changeSkillDirectory(
        { previousName: change.previousName, nextName: change.nextName, reuseIdentical: !change.previousName, files: change.files },
        () => apply(index + 1),
      );
    };
    return apply(0);
  }

  async applySnapshotRecord(input: {
    skillRepository: Repository<SkillEntity>;
    fileRepository: Repository<SkillFileEntity>;
    existing: SkillEntity | null;
    projectId: string;
    name: string;
    description: string;
    files: Array<{ path: string; content: string }>;
    clonedFrom?: { sourceSkillId: string; version?: string | null; clonedAt?: string | null } | null;
  }): Promise<SkillWithFiles> {
    this.assertValidPackage(input.files);
    const skill = await input.skillRepository.save(
      input.skillRepository.create({
        ...(input.existing ?? {}),
        name: input.name,
        description: input.description,
        originProjectId: input.projectId,
        installationOrigin: 'local',
        clonedFromSkillId: input.clonedFrom?.sourceSkillId ?? input.existing?.clonedFromSkillId ?? null,
        clonedFromVersion: input.clonedFrom?.version ?? input.existing?.clonedFromVersion ?? null,
        clonedAt: input.clonedFrom?.clonedAt ? new Date(input.clonedFrom.clonedAt) : (input.existing?.clonedAt ?? null),
      }),
    );
    if (input.existing) await input.fileRepository.delete({ skill: { id: skill.id } });
    await input.fileRepository.save(input.files.map((file) => input.fileRepository.create({ ...file, skill })));
    return (await input.skillRepository.findOneOrFail({ where: { id: skill.id }, relations: ['files', 'group'] })) as SkillWithFiles;
  }

  async importFiles(input: {
    name: string;
    description: string;
    files: Array<{ path: string; content: string }>;
    source?: { catalogId: string; version: string; digest: string };
  }): Promise<{ skillId: string }> {
    let installation: MarketplaceInstallationEntity | null = null;
    const source = input.source;
    return this.change(
      async (manager) => {
        installation = source
          ? await manager.findOneBy(MarketplaceInstallationEntity, {
              catalog: 'public',
              artifactType: 'skill',
              catalogId: source.catalogId,
              projectScope: 'personal',
            })
          : null;
        if (installation && installation.version === source?.version && installation.digest.replace(/^sha256:/, '') !== source.digest.replace(/^sha256:/, ''))
          throw new BadRequestException('Published skill version changed its digest');
        return typeof installation?.target?.skillId === 'string' ? installation.target.skillId : null;
      },
      async (manager, previous) => {
        if (previous && previous.installationOrigin !== 'downloaded') throw new BadRequestException('Marketplace skill target is not a downloaded skill');
        if (previous && installation?.version === source?.version) return { result: { skillId: previous.id }, next: previous };
        let name = previous?.name ?? input.name.trim();
        if (!previous) {
          let suffix = 1;
          while (await manager.exists(SkillEntity, { where: { name } })) name = `${input.name.trim()} (downloaded${suffix++ === 1 ? '' : ` ${suffix - 1}`})`;
        }
        const skill = await manager.save(
          SkillEntity,
          manager.create(SkillEntity, {
            ...(previous ? { id: previous.id } : {}),
            name,
            description: input.description,
            installationOrigin: 'downloaded',
            promptTemplate: input.files.find((file) => file.path === 'SKILL.md')?.content ?? '',
          }),
        );
        if (previous) await manager.delete(SkillFileEntity, { skill: { id: skill.id } });
        for (const file of input.files) {
          SkillFilePathPolicy.assertSkillFilePath(file.path);
          await manager.save(SkillFileEntity, manager.create(SkillFileEntity, { ...file, skill: { id: skill.id } }));
        }
        if (source)
          await manager.save(
            MarketplaceInstallationEntity,
            manager.create(MarketplaceInstallationEntity, {
              ...(installation ? { id: installation.id } : {}),
              catalog: 'public',
              artifactType: 'skill',
              catalogId: source.catalogId,
              projectScope: 'personal',
              version: source.version,
              digest: source.digest.replace(/^sha256:/, ''),
              target: { skillId: skill.id },
            }),
          );
        const next = (await manager.findOneOrFail(SkillEntity, { where: { id: skill.id }, relations: ['files', 'group'] })) as SkillWithFiles;
        return { result: { skillId: skill.id }, next };
      },
    );
  }

  async remove(id: string) {
    return this.change(id, async (manager, previous) => {
      const installations = await manager.findBy(MarketplaceInstallationEntity, { artifactType: 'skill', projectScope: 'personal' });
      for (const installation of installations) if (installation.target?.skillId === id) await manager.delete(MarketplaceInstallationEntity, installation.id);
      return { result: previous ? await manager.delete(SkillEntity, id) : { affected: 0, raw: [] }, next: null };
    });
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
      this.assertValidPackage(
        next.files.map(({ path: filePath, content }) => ({ path: filePath, content })),
        { allowMissingSkillMarkdown: Boolean(input.remove) },
      );
      return { result, next };
    });
  }

  async cloneToProject(input: { sourceSkillId: string; targetProjectId: string; requestedName?: string }): Promise<SkillWithFiles> {
    const key = `${input.targetProjectId}:${input.sourceSkillId}`;
    const pending = SkillMutationService.pendingClones.get(key);
    if (pending) return pending;
    const operation = this.cloneOnce(input).finally(() => SkillMutationService.pendingClones.delete(key));
    SkillMutationService.pendingClones.set(key, operation);
    return operation;
  }

  private async cloneOnce(input: { sourceSkillId: string; targetProjectId: string; requestedName?: string }): Promise<SkillWithFiles> {
    return this.change(null, async (manager) => {
      const existing = (await manager.findOne(SkillEntity, {
        where: { originProjectId: input.targetProjectId, clonedFromSkillId: input.sourceSkillId },
        relations: ['files', 'group'],
      })) as SkillWithFiles | null;
      if (existing) return { result: existing, next: existing };
      const source = (await manager.findOne(SkillEntity, { where: { id: input.sourceSkillId }, relations: ['files', 'group'] })) as SkillWithFiles | null;
      if (!source) throw new NotFoundException('Source skill not found');
      this.assertValidPackage(source.files.map(({ path, content }) => ({ path, content })));
      const targetSkills = await manager.findBy(SkillEntity, { originProjectId: input.targetProjectId });
      const name = resolveUniqueResourceName(input.requestedName?.trim() || source.name, targetSkills);
      const skill = await manager.save(
        SkillEntity,
        manager.create(SkillEntity, {
          name,
          description: source.description,
          installationOrigin: 'local',
          groupId: null,
          promptTemplate: source.files.find((file) => file.path === 'SKILL.md')?.content ?? null,
          originProjectId: input.targetProjectId,
          originCapabilityId: null,
          clonedFromSkillId: source.id,
          clonedFromVersion: null,
          clonedAt: new Date(),
        }),
      );
      for (const file of source.files) {
        await manager.save(SkillFileEntity, manager.create(SkillFileEntity, { path: file.path, content: file.content, skill: { id: skill.id } }));
      }
      const next = (await manager.findOneOrFail(SkillEntity, { where: { id: skill.id }, relations: ['files', 'group'] })) as SkillWithFiles;
      return { result: next, next };
    });
  }

  private async assertUniqueName(manager: EntityManager, projectId: string | null, name: string, excludedId?: string): Promise<void> {
    const normalized = normalizeResourceName(name);
    const candidates = (await manager.find(SkillEntity)).filter((candidate) => (candidate.originProjectId ?? null) === projectId);
    if (candidates.some((candidate) => candidate.id !== excludedId && normalizeResourceName(candidate.name) === normalized))
      throw new BadRequestException('Já existe uma skill com este nome neste projeto');
  }

  private assertValidPackage(files: Array<{ path: string; content: string }>, options: { allowMissingSkillMarkdown?: boolean } = {}): void {
    const paths = new Set<string>();
    for (const file of files) {
      SkillFilePathPolicy.assertSkillFilePath(file.path);
      if (file.content.includes('\0')) throw new BadRequestException(`Binary skill files are not supported: ${file.path}`);
      const normalized = file.path.toLocaleLowerCase();
      if (paths.has(normalized)) throw new BadRequestException(`Duplicate skill file path: ${file.path}`);
      paths.add(normalized);
    }
    if (!options.allowMissingSkillMarkdown && !files.some((file) => file.path === 'SKILL.md')) throw new BadRequestException('Skill package requires SKILL.md');
    const manifest = files.find((file) => file.path === 'manifest.json');
    if (!manifest) return;
    let value: { scripts?: Array<{ entrypoint?: unknown }> };
    try {
      value = JSON.parse(manifest.content);
    } catch {
      throw new BadRequestException('Skill manifest.json must contain valid JSON');
    }
    for (const script of value.scripts ?? []) {
      if (typeof script.entrypoint !== 'string' || !paths.has(script.entrypoint.toLocaleLowerCase()))
        throw new BadRequestException(`Skill script entrypoint does not exist: ${String(script.entrypoint ?? '')}`);
    }
  }
}
