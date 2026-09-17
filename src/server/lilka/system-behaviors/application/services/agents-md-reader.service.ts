import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { LifecycleHookPayload } from '@/server/shared/types/lifecycle-hook';

@Injectable()
export class AgentsMdReaderService {
  constructor(
    @Optional() @InjectRepository(ProjectEntity) private readonly projects?: Repository<ProjectEntity>,
    @Optional() private readonly roots: PortableRootResolver = new PortableRootResolver(),
    @Optional() private readonly filesystem: PortableFilesystem = new PortableFilesystem(),
  ) {}

  async read(payload: LifecycleHookPayload): Promise<string> {
    const project = await this.projects?.findOne({ where: { id: payload.projectId } });
    const fallback = payload.cwd?.trim();
    if (!project && !fallback) return '';
    try {
      const location = await this.roots.resolveForProject(
        project ?? { localFolderPath: fallback ?? null, harnessRepositoryPath: null },
      );
      const content = (await this.filesystem.readText(location.root, 'agents.md')).trim();
      return content ? `# ${location.mode === 'dedicated' ? 'Harness repository' : '.agents'}/agents.md\n\n${content}` : '';
    } catch {
      // Optional project file.
      return '';
    }
  }
}
