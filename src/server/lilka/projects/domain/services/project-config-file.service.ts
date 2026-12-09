import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import YAML from 'yaml';
import { z } from 'zod';
import { DOTAGENTS_LAYOUT } from '@/server/shared/dotagents';
import { type ProjectSubproject, ProjectSubprojectSchema } from '@/server/shared/dotagents/dotagents-project-config.schema';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type { ProjectSubproject } from '@/server/shared/dotagents/dotagents-project-config.schema';

export const ProjectConfigSchema = z
  .object({
    schema: z.literal(1).default(1),
    project: z
      .object({
        name: z.string().trim().min(1).max(100).optional(),
        description: z.string().max(500).nullable().optional(),
      })
      .default({}),
    /** Registered subprojects. Each path resolves to `<project>/<path>/.agents`. */
    subprojects: z.array(ProjectSubprojectSchema).max(256).default([]),
  })
  .passthrough();

export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;

/**
 * Portable project configuration stored in the DotAgents root as
 * `.agents/config.yaml`. It is committed with the project when the Harness is
 * shared, so identity settings follow the repository instead of one machine.
 */
@Injectable()
export class ProjectConfigFileService {
  constructor(
    @InjectPinoLogger(ProjectConfigFileService.name) private readonly logger: PinoLogger,
    @Optional() private readonly projectRepository?: ProjectRepository,
  ) {}

  /** Portable root for the project: the dedicated Harness repo or `<folder>/.agents`. */
  private root(project: Pick<ProjectEntity, 'localFolderPath' | 'harnessRepositoryPath'>): string | null {
    const dedicated = project.harnessRepositoryPath?.trim();
    if (dedicated && isAbsolute(dedicated)) return dedicated;
    const folder = project.localFolderPath?.trim();
    if (!folder || !isAbsolute(folder)) return null;
    return join(folder, '.agents');
  }

  async read(project: Pick<ProjectEntity, 'localFolderPath' | 'harnessRepositoryPath'>): Promise<ProjectConfig | null> {
    const root = this.root(project);
    if (!root) return null;
    const source = await readFile(join(root, DOTAGENTS_LAYOUT.configFile), 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!source) return null;
    return ProjectConfigSchema.parse(YAML.parse(source) ?? {});
  }

  /** Mirrors the project identity into `.agents/config.yaml`; never blocks the SQLite write. */
  async write(project: ProjectEntity): Promise<void> {
    const root = this.root(project);
    if (!root) return;
    try {
      const existing = await this.read(project).catch(() => null);
      const config: ProjectConfig = ProjectConfigSchema.parse({
        ...(existing ?? {}),
        schema: 1,
        project: { name: project.name, ...(project.description !== undefined ? { description: project.description } : {}) },
      });
      const path = join(root, DOTAGENTS_LAYOUT.configFile);
      await mkdir(dirname(path), { recursive: true });
      const temporary = `${path}.${process.pid}.tmp`;
      await writeFile(temporary, YAML.stringify(config), 'utf8');
      await rename(temporary, path);
    } catch (error) {
      this.logger.warn(`Could not write ${DOTAGENTS_LAYOUT.configFile}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async readSubprojects(project: Pick<ProjectEntity, 'localFolderPath' | 'harnessRepositoryPath'>): Promise<ProjectSubproject[]> {
    return (await this.read(project))?.subprojects ?? [];
  }

  /** Registers subprojects in the portable project config; each resolves to `<path>/.agents`. */
  async writeSubprojects(
    project: Pick<ProjectEntity, 'localFolderPath' | 'harnessRepositoryPath'>,
    subprojects: ProjectSubproject[],
  ): Promise<ProjectSubproject[]> {
    const root = this.root(project);
    if (!root) return [];
    const existing = (await this.read(project).catch(() => null)) ?? ProjectConfigSchema.parse({});
    const next = ProjectConfigSchema.parse({ ...existing, subprojects }).subprojects;
    const path = join(root, DOTAGENTS_LAYOUT.configFile);
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.tmp`;
    await writeFile(temporary, YAML.stringify({ ...existing, subprojects: next }), 'utf8');
    await rename(temporary, path);
    return next;
  }

  /**
   * Applies the portable identity to SQLite after a checkout brings a shared
   * Harness. Local-only fields are never touched; conflicting names are skipped.
   */
  async reconcileAll(): Promise<void> {
    if (!this.projectRepository) return;
    const projects = await this.projectRepository.findAll();
    for (const project of projects) await this.reconcileProject(project, projects);
  }

  private async reconcileProject(project: ProjectEntity, projects: ProjectEntity[]): Promise<void> {
    const config = await this.read(project).catch((error) => {
      this.logger.warn(`Could not read ${DOTAGENTS_LAYOUT.configFile} for ${project.id}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    });
    if (!config) {
      // First boot after the portable config was introduced: publish the
      // current identity so a shared Harness starts carrying it in git.
      await this.write(project);
      return;
    }
    const patch = this.identityPatch(project, config, projects);
    if (Object.keys(patch).length > 0) await this.projectRepository?.update(project.id, patch);
  }

  private identityPatch(project: ProjectEntity, config: ProjectConfig, projects: ProjectEntity[]): Partial<ProjectEntity> {
    const patch: Partial<ProjectEntity> = {};
    const name = config.project.name?.trim();
    if (name && name !== project.name) {
      const taken = projects.some((candidate) => candidate.id !== project.id && candidate.name.toLowerCase() === name.toLowerCase());
      if (taken) this.logger.warn(`Portable project name "${name}" already exists locally; keeping ${project.name}`);
      else patch.name = name;
    }
    if (config.project.description !== undefined && config.project.description !== project.description) patch.description = config.project.description;
    return patch;
  }
}
