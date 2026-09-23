import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgentGuideBindingEntity } from '../domain/entities/agent-guide-binding.entity';
import type { ResolvedGuide, ResolvedGuideContext } from '../domain/guide.types';
import { GuideService } from './guide.service';

export type GuideResolutionInput = {
  projectId: string;
  agentId?: string;
  prompt?: string;
  paths?: string[];
  tools?: string[];
  skipProjectInstructions?: boolean;
};

@Injectable()
export class GuideResolverService {
  constructor(
    private readonly service: GuideService,
    @InjectRepository(AgentGuideBindingEntity) private readonly bindings: Repository<AgentGuideBindingEntity>,
  ) {}

  async resolve(input: GuideResolutionInput): Promise<ResolvedGuideContext> {
    const guides = (await this.service.list(input.projectId)).filter(
      (guide) => guide.isActive && !(input.skipProjectInstructions && guide.kind === 'project-instructions'),
    );
    const agentBindings = input.agentId ? await this.bindings.find({ where: { agentId: input.agentId } }) : [];
    const bindingByGuide = new Map(agentBindings.map((binding) => [binding.guideId, binding.alwaysLoadForAgent]));
    const injected: ResolvedGuide[] = [];
    const discoverable: Array<Omit<ResolvedGuide, 'content'>> = [];
    const failures: ResolvedGuideContext['failures'] = [];
    const prompt = (input.prompt ?? '').toLocaleLowerCase();
    for (const guide of guides) {
      const binding = bindingByGuide.get(guide.id);
      const audience = guide.audience ?? (guide.isPublic ? 'all-project-agents' : 'selected-agents');
      if (audience === 'selected-agents' && binding === undefined) continue;
      const reasons = this.matchReasons(guide.matchers ?? {}, prompt, input.paths ?? [], input.tools ?? []);
      const required = guide.loading === 'always' || binding === true || (guide.loading === 'on-match' && reasons.length > 0);
      const manifest: Omit<ResolvedGuide, 'content'> = {
        id: guide.id,
        name: guide.name,
        description: guide.description,
        kind: guide.kind,
        loading: guide.loading,
        sourceType: guide.sourceType,
        sourcePath: guide.sourcePath,
        hash: guide.contentHash,
        version: guide.version,
        required,
        reasons,
      };
      if (!required) {
        discoverable.push(manifest);
        continue;
      }
      try {
        const content = await this.service.content(guide);
        injected.push({ ...manifest, content });
      } catch (error) {
        failures.push({ guideId: guide.id, name: guide.name, required, error: error instanceof Error ? error.message : String(error) });
      }
    }
    const requiredFailure = failures.find((failure) => failure.required);
    if (requiredFailure) throw new Error(`Required guide unavailable: ${requiredFailure.name}: ${requiredFailure.error}`);
    return { injected: this.dedupe(injected), discoverable, failures };
  }

  private matchReasons(matchers: { intents?: string[]; paths?: string[]; tools?: string[] }, prompt: string, paths: string[], tools: string[]): string[] {
    const reasons: string[] = [];
    for (const intent of matchers.intents ?? []) if (prompt.includes(intent.toLocaleLowerCase())) reasons.push(`intent:${intent}`);
    for (const pattern of matchers.paths ?? []) if (paths.some((path) => this.glob(pattern, path))) reasons.push(`path:${pattern}`);
    for (const tool of matchers.tools ?? []) if (tools.includes(tool)) reasons.push(`tool:${tool}`);
    return [...new Set(reasons)];
  }

  private glob(pattern: string, value: string): boolean {
    const escaped = pattern
      .split('**')
      .map((part) => part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]*'))
      .join('.*');
    const normalized = value.replaceAll('\\', '/');
    return new RegExp(`^${escaped}$`).test(normalized) || new RegExp(`(?:^|/)${escaped}$`).test(normalized);
  }

  private dedupe(guides: ResolvedGuide[]): ResolvedGuide[] {
    const seen = new Set<string>();
    return guides.filter((guide) => {
      const key = `${guide.id}:${guide.hash}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
}
