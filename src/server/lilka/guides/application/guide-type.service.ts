import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type Repository } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { PortableFilesystem } from '../../harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '../../harness/portable/portable-root-resolver.service';
import { PortableConfigurationStore } from '../../harness/portable-resources/portable-configuration-store.service';
import { ProjectEntity } from '../../projects/domain/entities/project.entity';
import { GuideEntity } from '../domain/entities/guide.entity';
import { GuideTypeEntity } from '../domain/entities/guide-type.entity';

const RESERVED = 'project-instructions';
const normalize = (value: string) => value.trim().toLocaleLowerCase();

@Injectable()
export class GuideTypeService {
  constructor(
    @InjectRepository(GuideTypeEntity) private readonly types: Repository<GuideTypeEntity>,
    @InjectRepository(GuideEntity) private readonly guides: Repository<GuideEntity>,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    private readonly dataSource: DataSource,
    private readonly portableRoots: PortableRootResolver,
    private readonly portableFilesystem: PortableFilesystem,
    private readonly portableConfiguration: PortableConfigurationStore,
  ) {}

  async list(projectId: string): Promise<GuideTypeEntity[]> {
    await this.importPortableTypes(projectId);
    const existing = await this.types.find({ where: { projectId }, order: { reserved: 'DESC', displayName: 'ASC' } });
    if (!existing.some((type) => type.slug === RESERVED)) {
      await this.types.save(this.types.create({ projectId, slug: RESERVED, displayName: 'Project instructions', description: '', reserved: true }));
      return this.list(projectId);
    }
    return existing;
  }

  async create(input: { projectId: string; slug: string; displayName: string; description?: string }): Promise<GuideTypeEntity> {
    const slug = normalize(input.slug);
    if (slug === RESERVED) throw new BadRequestException('project-instructions is reserved');
    const collision = await this.types.findOne({ where: { projectId: input.projectId, slug } });
    if (collision) throw new BadRequestException('A Guide type with this slug already exists');
    const description = input.description ?? '';
    const portable = await this.portableForProject(input.projectId);
    if (portable && (await this.exists(portable.root, `guides/${slug}`))) throw new BadRequestException('The portable Guide type directory already exists');
    if (portable) await this.portableConfiguration.writeGuideType(portable.root, { slug, displayName: input.displayName, description });
    try {
      return await this.types.save(this.types.create({ ...input, slug, description, reserved: false }));
    } catch (error) {
      if (portable) await this.portableFilesystem.remove(portable.root, `guides/${slug}/_type.md`).catch(() => undefined);
      throw error;
    }
  }

  async rename(input: { projectId: string; slug: string; nextSlug: string; displayName: string; description?: string }): Promise<GuideTypeEntity> {
    const slug = normalize(input.slug);
    const nextSlug = normalize(input.nextSlug);
    const current = await this.types.findOne({ where: { projectId: input.projectId, slug } });
    if (!current) throw new NotFoundException('Guide type not found');
    if (current.reserved || nextSlug === RESERVED) throw new BadRequestException('Reserved Guide types cannot be renamed');
    const collision = await this.types.findOne({ where: { projectId: input.projectId, slug: nextSlug } });
    if (collision && collision.id !== current.id) throw new BadRequestException('A Guide type with this slug already exists');
    const description = input.description ?? current.description;
    const portable = await this.preparePortableRename(input.projectId, slug, nextSlug);
    try {
      if (portable) {
        if (slug !== nextSlug) await this.portableFilesystem.rename(portable.root, portable.source, portable.target);
        await this.portableConfiguration.writeGuideType(portable.root, { slug: nextSlug, displayName: input.displayName, description });
      }
      await runSerializedTransaction(this.dataSource, async (manager) => {
        await manager.update(GuideEntity, { projectId: input.projectId, kind: slug }, { kind: nextSlug });
        await manager.update(GuideTypeEntity, current.id, {
          slug: nextSlug,
          displayName: input.displayName,
          description,
        });
      });
    } catch (error) {
      if (portable) {
        try {
          if (slug !== nextSlug) await this.portableFilesystem.rename(portable.root, portable.target, portable.source);
          if (portable.originalMetadata === null) {
            await this.removeIfPresent(portable.root, `${portable.source}/_type.md`);
          } else {
            await this.portableFilesystem.writeTextAtomic(portable.root, `${portable.source}/_type.md`, portable.originalMetadata);
          }
        } catch (rollbackError) {
          throw new AggregateError([error, rollbackError], 'Guide type rename failed and its portable directory could not be restored');
        }
      }
      throw error;
    }
    const renamed = await this.types.findOne({ where: { id: current.id } });
    if (!renamed) throw new NotFoundException('Renamed Guide type was not found');
    return renamed;
  }

  private async preparePortableRename(projectId: string, slug: string, nextSlug: string) {
    const project = await this.projects.findOne({ where: { id: projectId } });
    if (!project?.localFolderPath) return null;
    const { root } = await this.portableRoots.resolveForProject(project);
    const source = `guides/${slug}`;
    const target = `guides/${nextSlug}`;
    const sourceExists = await this.exists(root, source);
    const targetExists = slug === nextSlug ? sourceExists : await this.exists(root, target);
    if (!sourceExists) {
      if (targetExists) throw new BadRequestException('The target portable Guide type directory already exists');
      return null;
    }
    if (slug !== nextSlug && targetExists) throw new BadRequestException('The target portable Guide type directory already exists');
    const originalMetadata = await this.readIfPresent(root, `${source}/_type.md`);
    return { root, source, target, originalMetadata };
  }

  private async exists(root: string, path: string): Promise<boolean> {
    try {
      await this.portableFilesystem.stat(root, path);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  private async readIfPresent(root: string, path: string): Promise<string | null> {
    try {
      return await this.portableFilesystem.readText(root, path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  private async removeIfPresent(root: string, path: string): Promise<void> {
    if (await this.exists(root, path)) await this.portableFilesystem.remove(root, path);
  }

  async remove(projectId: string, slugValue: string): Promise<void> {
    const slug = normalize(slugValue);
    const current = await this.types.findOne({ where: { projectId, slug } });
    if (!current) return;
    if (current.reserved) throw new BadRequestException('Reserved Guide types cannot be removed');
    if (await this.guides.exists({ where: { projectId, kind: slug } })) throw new BadRequestException('Move or delete Guides before removing their type');
    const portable = await this.portableForProject(projectId);
    const metadata = portable ? await this.readIfPresent(portable.root, `guides/${slug}/_type.md`) : null;
    if (portable && metadata !== null) await this.portableFilesystem.remove(portable.root, `guides/${slug}/_type.md`);
    try {
      await this.types.remove(current);
    } catch (error) {
      if (portable && metadata !== null) await this.portableFilesystem.writeTextAtomic(portable.root, `guides/${slug}/_type.md`, metadata);
      throw error;
    }
  }

  private async portableForProject(projectId: string) {
    const project = await this.projects.findOne({ where: { id: projectId } });
    if (!project?.localFolderPath || !project.harnessSharingEnabled || project.harnessAdoptionStatus !== 'adopted') return null;
    const portable = await this.portableRoots.resolveForProject(project);
    return portable.migrationState === 'migrated' || portable.migrationState === 'incomplete' ? portable : null;
  }

  private async importPortableTypes(projectId: string): Promise<void> {
    const portable = await this.portableForProject(projectId);
    if (!portable) return;
    const paths = await this.portableFilesystem.list(portable.root, 'guides').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const metadataPaths = paths.filter((path) => /^guides\/[^/]+\/_type\.md$/.test(path));
    const portableSlugs = new Set<string>();
    for (const path of metadataPaths) {
      const slug = path.split('/')[1];
      if (slug === RESERVED) continue;
      const value = await this.portableConfiguration.readGuideType(portable.root, slug);
      portableSlugs.add(slug);
      const current = await this.types.findOne({ where: { projectId, slug } });
      if (current) {
        if (current.displayName !== value.displayName || current.description !== value.description)
          await this.types.update(current.id, { displayName: value.displayName, description: value.description });
      } else {
        await this.types.save(this.types.create({ projectId, slug, displayName: value.displayName, description: value.description, reserved: false }));
      }
    }
    const currentTypes = await this.types.find({ where: { projectId, reserved: false } });
    for (const type of currentTypes) {
      if (portableSlugs.has(type.slug)) continue;
      if (!(await this.guides.exists({ where: { projectId, kind: type.slug } }))) await this.types.remove(type);
    }
  }
}
