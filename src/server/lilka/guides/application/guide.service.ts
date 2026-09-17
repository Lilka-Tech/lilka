import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { AgentGuideBindingEntity } from '../domain/entities/agent-guide-binding.entity';
import { GuideEntity } from '../domain/entities/guide.entity';
import { GuideRevisionEntity } from '../domain/entities/guide-revision.entity';
import type { GuideCreateInput, GuideUpdateInput } from '../inbound/guide.schemas';

const AGENTS_NAME = 'agents.md';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class GuideService {
  constructor(
    @InjectRepository(GuideEntity) private readonly guides: Repository<GuideEntity>,
    @InjectRepository(GuideRevisionEntity) private readonly revisions: Repository<GuideRevisionEntity>,
    @InjectRepository(AgentGuideBindingEntity) private readonly bindings: Repository<AgentGuideBindingEntity>,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    @InjectRepository(AgentEntity) private readonly agents: Repository<AgentEntity>,
    private readonly portableRoots: PortableRootResolver,
    private readonly portableFilesystem: PortableFilesystem,
  ) {}

  async list(projectId: string): Promise<GuideEntity[]> {
    await this.ensureAgentsGuide(projectId);
    const guides = await this.guides.find({ where: { projectId }, relations: { bindings: true }, order: { isProtected: 'DESC', name: 'ASC' } });
    for (const guide of guides) {
      if (guide.sourceType !== 'workspace-file') continue;
      try {
        const nextHash = hash(await this.content(guide));
        if (nextHash !== guide.contentHash) {
          guide.contentHash = nextHash;
          guide.version += 1;
          await this.guides.save(guide);
          await this.recordRevision(guide);
        }
      } catch {
        // Availability is reported by the caller; retain the last known hash/version for provenance.
      }
    }
    return guides;
  }

  async listAccessible(projectId: string, agentId?: string | null): Promise<GuideEntity[]> {
    const guides = await this.list(projectId);
    return guides.filter(
      (guide) =>
        (guide.audience ?? (guide.isPublic ? 'all-project-agents' : 'selected-agents')) === 'all-project-agents' ||
        Boolean(agentId && guide.bindings?.some((binding) => binding.agentId === agentId)),
    );
  }

  async create(input: GuideCreateInput): Promise<GuideEntity> {
    await this.project(input.projectId);
    this.assertSource(input);
    this.assertMatchers(input);
    if (input.sourceType === 'workspace-file') await this.readWorkspaceFile(input.projectId, input.sourcePath ?? '');
    const entity = this.guides.create({
      ...input,
      sourcePath: input.sourcePath ?? null,
      managedContent: input.managedContent ?? null,
      matchers: input.matchers ?? {},
    });
    const content =
      input.sourceType === 'managed' ? (input.managedContent ?? '') : (await this.readWorkspaceFile(input.projectId, input.sourcePath ?? '')).content;
    entity.contentHash = hash(content);
    const saved = await this.guides.save(entity);
    await this.recordRevision(saved);
    return saved;
  }

  async update(input: GuideUpdateInput): Promise<GuideEntity> {
    const guide = await this.owned(input.id, input.projectId);
    if (guide.isProtected) throw new BadRequestException('Protected guides must be edited at their workspace source');
    const next = { ...guide, ...input } as GuideEntity;
    this.assertSource(next);
    this.assertMatchers(next);
    const content =
      next.sourceType === 'managed' ? (next.managedContent ?? '') : (await this.readWorkspaceFile(input.projectId, next.sourcePath ?? '')).content;
    const nextHash = hash(content);
    const behaviorChanged = nextHash !== guide.contentHash || this.behaviorSignature(next) !== this.behaviorSignature(guide);
    if (behaviorChanged) next.version += 1;
    next.contentHash = nextHash;
    const saved = await this.guides.save(next);
    if (behaviorChanged) await this.recordRevision(saved);
    return saved;
  }

  async remove(id: string, projectId: string): Promise<void> {
    const guide = await this.owned(id, projectId);
    if (guide.isProtected) throw new BadRequestException('Protected guides cannot be deleted');
    await this.guides.remove(guide);
  }

  async bind(projectId: string, guideId: string, agentId: string, alwaysLoadForAgent: boolean): Promise<void> {
    const guide = await this.owned(guideId, projectId);
    const agent = await this.agents.findOne({ where: { id: agentId as never } });
    if (!agent || agent.scopeProjectId !== projectId) throw new NotFoundException('Agent not found in active project');
    const existing = await this.bindings.findOne({ where: { guideId, agentId } });
    if (existing?.alwaysLoadForAgent === alwaysLoadForAgent) return;
    await this.bindings.save(
      existing
        ? { ...existing, alwaysLoadForAgent, mode: alwaysLoadForAgent ? 'required' : 'available' }
        : this.bindings.create({ guideId, agentId, alwaysLoadForAgent, mode: alwaysLoadForAgent ? 'required' : 'available' }),
    );
    await this.recordBehaviorChange(guide);
  }

  async unbind(projectId: string, guideId: string, agentId: string): Promise<void> {
    const guide = await this.owned(guideId, projectId);
    const result = await this.bindings.delete({ guideId, agentId });
    if (result.affected) await this.recordBehaviorChange(guide);
  }

  async content(guide: GuideEntity): Promise<string> {
    if (guide.sourceType === 'managed') return guide.managedContent?.trim() ?? '';
    if (guide.kind === 'project-instructions') return (await this.readPortableInstructions(await this.project(guide.projectId))).content.trim();
    return (await this.readWorkspaceFile(guide.projectId, guide.sourcePath ?? '')).content.trim();
  }

  async history(id: string, projectId: string): Promise<GuideRevisionEntity[]> {
    await this.owned(id, projectId);
    return this.revisions.find({ where: { guideId: id, projectId }, order: { version: 'DESC' }, take: 20 });
  }

  async ensureAgentsGuide(projectId: string): Promise<GuideEntity | null> {
    const project = await this.project(projectId);
    if (!project.localFolderPath) return null;
    const existing = await this.guides.findOne({ where: { projectId, kind: 'project-instructions' } });
    let content: string;
    try {
      content = (await this.readPortableInstructions(project)).content;
    } catch {
      return existing;
    }
    const contentHash = hash(content);
    if (existing) {
      if (existing.contentHash !== contentHash) {
        const saved = await this.guides.save({
          ...existing,
          name: AGENTS_NAME,
          description: 'Mandatory project instructions discovered from the active workspace.',
          kind: 'project-instructions',
          sourceType: 'workspace-file',
          sourcePath: AGENTS_NAME,
          managedContent: null,
          loading: 'always',
          isPublic: true,
          audience: 'all-project-agents',
          isActive: true,
          isProtected: true,
          contentHash,
          version: existing.version + 1,
        });
        await this.recordRevision(saved);
        return saved;
      }
      if (!existing.isProtected || existing.sourceType !== 'workspace-file') {
        return this.guides.save({
          ...existing,
          name: AGENTS_NAME,
          description: 'Mandatory project instructions discovered from the active workspace.',
          kind: 'project-instructions',
          sourceType: 'workspace-file',
          sourcePath: AGENTS_NAME,
          managedContent: null,
          loading: 'always',
          isPublic: true,
          audience: 'all-project-agents',
          isActive: true,
          isProtected: true,
        });
      }
      return existing;
    }
    const saved = await this.guides.save(
      this.guides.create({
        projectId,
        name: AGENTS_NAME,
        description: 'Mandatory project instructions discovered from the active workspace.',
        kind: 'project-instructions',
        sourceType: 'workspace-file',
        sourcePath: AGENTS_NAME,
        managedContent: null,
        loading: 'always',
        matchers: {},
        isPublic: true,
        audience: 'all-project-agents',
        isActive: true,
        isProtected: true,
        contentHash,
        version: 1,
      }),
    );
    await this.recordRevision(saved);
    return saved;
  }

  private assertSource(input: { sourceType: string; sourcePath?: string | null; managedContent?: string | null }) {
    if (input.sourceType === 'managed' && !input.managedContent?.trim()) throw new BadRequestException('Managed guide content is required');
    if (input.sourceType === 'workspace-file' && !input.sourcePath?.trim()) throw new BadRequestException('Workspace guide path is required');
  }

  private assertMatchers(input: { loading?: string; matchers?: { intents?: string[]; paths?: string[]; tools?: string[] } | null }) {
    if (input.loading !== 'on-match') return;
    const matchers = input.matchers;
    if (![...(matchers?.intents ?? []), ...(matchers?.paths ?? []), ...(matchers?.tools ?? [])].some((value) => value.trim())) {
      throw new BadRequestException('Required-on-match guides need at least one intent, path glob, or tool matcher');
    }
    if ((matchers?.paths ?? []).some((value) => isAbsolute(value) || value.split(/[\\/]+/).includes('..'))) {
      throw new BadRequestException('Guide path matchers must stay relative to the project workspace');
    }
  }

  private behaviorSignature(guide: GuideEntity): string {
    return JSON.stringify({
      name: guide.name,
      description: guide.description,
      kind: guide.kind,
      sourceType: guide.sourceType,
      sourcePath: guide.sourcePath,
      loading: guide.loading,
      matchers: guide.matchers,
      isPublic: guide.isPublic,
      audience: guide.audience,
      isActive: guide.isActive,
    });
  }

  private async recordBehaviorChange(guide: GuideEntity): Promise<void> {
    guide.version += 1;
    const saved = await this.guides.save(guide);
    saved.bindings = await this.bindings.find({ where: { guideId: guide.id } });
    await this.recordRevision(saved);
  }

  private async project(id: string): Promise<ProjectEntity> {
    const project = await this.projects.findOne({ where: { id } });
    if (!project) throw new NotFoundException('Project not found');
    return project;
  }

  private async owned(id: string, projectId: string): Promise<GuideEntity> {
    const guide = await this.guides.findOne({ where: { id, projectId }, relations: { bindings: true } });
    if (!guide) throw new NotFoundException('Guide not found in active project');
    return guide;
  }

  private async readWorkspaceFile(projectId: string, sourcePath: string): Promise<{ content: string; absolutePath: string }> {
    const project = await this.project(projectId);
    if (!project.localFolderPath) throw new BadRequestException('Project has no workspace');
    if (isAbsolute(sourcePath)) throw new BadRequestException('Guide path must be relative to the project workspace');
    const root = await realpath(project.localFolderPath);
    const candidate = resolve(root, sourcePath);
    const actual = await realpath(candidate).catch(() => {
      throw new NotFoundException(`Guide file not found: ${sourcePath}`);
    });
    const rel = relative(root, actual);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new BadRequestException('Guide file escapes the project workspace');
    return { content: await readFile(actual, 'utf8'), absolutePath: actual };
  }

  private async readPortableInstructions(project: ProjectEntity): Promise<{ content: string; absolutePath: string }> {
    const portable = await this.portableRoots.resolveForProject(project);
    const absolutePath = resolve(portable.root, AGENTS_NAME);
    // `agents.md` is optional: a project-instructions guide can exist in the
    // database before the portable file is materialized on disk. Treat a missing
    // file as empty instructions instead of surfacing a noisy ENOENT that fails
    // the whole snapshot/projection refresh.
    try {
      return { content: await this.portableFilesystem.readText(portable.root, AGENTS_NAME), absolutePath };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { content: '', absolutePath };
      throw error;
    }
  }

  private async recordRevision(guide: GuideEntity): Promise<void> {
    const existing = await this.revisions.findOne({ where: { guideId: guide.id, version: guide.version } });
    if (!existing) {
      await this.revisions.save(
        this.revisions.create({
          projectId: guide.projectId,
          guideId: guide.id,
          version: guide.version,
          contentHash: guide.contentHash,
          snapshot: {
            name: guide.name,
            description: guide.description,
            kind: guide.kind,
            sourceType: guide.sourceType,
            sourcePath: guide.sourcePath,
            loading: guide.loading,
            matchers: guide.matchers,
            isPublic: guide.isPublic,
            isActive: guide.isActive,
            audience: guide.audience,
            bindings: (guide.bindings ?? []).map(({ agentId, mode, alwaysLoadForAgent }) => ({ agentId, mode, alwaysLoadForAgent })),
          },
        }),
      );
    }
  }
}
