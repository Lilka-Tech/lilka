import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { DOTAGENTS_LAYOUT } from '@/server/shared/dotagents/dotagents-slug';
import {
  type ProjectsCatalog,
  type ProjectsCatalogEntry,
  ProjectsCatalogSchema,
  parseProjectsCatalog,
  serializeProjectsCatalog,
} from '@/server/shared/dotagents/dotagents-user-config.schema';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectConfigFileService } from './project-config-file.service';

/**
 * Portable project catalog at `~/.agents/projects.yaml`. It is a projection of
 * the local project registry: the SQLite row remains the runtime index, and the
 * YAML makes the list portable and readable by the Home Agent.
 */
@Injectable()
export class ProjectsCatalogFileService {
  constructor(private readonly projectConfig: ProjectConfigFileService) {}

  path(): string {
    return join(resolveDotAgentsUserRoot(), DOTAGENTS_LAYOUT.projectsFile);
  }

  async read(): Promise<ProjectsCatalog> {
    const source = await readFile(this.path(), 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    return parseProjectsCatalog(source);
  }

  async write(catalog: ProjectsCatalog): Promise<void> {
    const path = this.path();
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.tmp`;
    await writeFile(temporary, serializeProjectsCatalog(ProjectsCatalogSchema.parse(catalog)), 'utf8');
    await rename(temporary, path);
  }

  /** Rewrites the catalog from the registered projects; the home-backed row is not a project. */
  async sync(projects: ProjectEntity[]): Promise<ProjectsCatalog> {
    const entries: ProjectsCatalogEntry[] = [];
    for (const project of projects) {
      const path = project.localFolderPath?.trim();
      if (!path || isHomeProjectPath(path)) continue;
      const subprojects = (await this.projectConfig.readSubprojects(project).catch(() => [])).map((subproject) => subproject.path);
      entries.push({ id: project.id, name: project.name, path, subprojects });
    }
    const catalog = ProjectsCatalogSchema.parse({ version: 1, projects: entries });
    await this.write(catalog);
    return catalog;
  }

  async remove(id: string): Promise<ProjectsCatalog> {
    const catalog = await this.read();
    const next = ProjectsCatalogSchema.parse({ ...catalog, projects: catalog.projects.filter((entry) => entry.id !== id) });
    await this.write(next);
    return next;
  }
}
