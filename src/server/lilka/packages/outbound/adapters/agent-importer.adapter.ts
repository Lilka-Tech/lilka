import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentToolPermissionEntity } from '@/server/lilka/agents/domain/entities/agent-tool-permission.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { AgentImporterContract } from '../../domain/contracts/agent-importer.contract';
import type { AgentImporterRefs } from '../../domain/dtos/package.dto';
import { PackageResourceContract } from '../../domain/contracts/package-resource.contract';
import type { TransactionContext } from '../../domain/contracts/transaction-context.type';
import { NameResolverService } from '../../domain/services/name-resolver.service';
import type { PackageAgent } from '../../domain/dtos/package.dto';

@Injectable()
export class AgentImporterAdapter implements AgentImporterContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly nameResolver: NameResolverService,
    private readonly packagesResource: PackageResourceContract,
  ) {}

  async importAgent(agent: PackageAgent, ctx: TransactionContext, refs: AgentImporterRefs): Promise<{ id: string }> {
    this.logger.info(`input=${JSON.stringify({ name: agent.name, skills: refs.skillIds.length, tools: agent.toolRefs.length })}`);
    const agentRepo = ctx.getRepository(AgentEntity);
    const permissionRepo = ctx.getRepository(AgentToolPermissionEntity);

    const name = await this.nameResolver.resolveUniqueName(agent.name, agentRepo);

    const saved = await agentRepo.save(
      agentRepo.create({
        name,
        description: agent.description,
        systemPrompt: agent.systemPrompt,
        temperature: agent.temperature ?? undefined,
        maxTokens: agent.maxTokens ?? undefined,
        topP: agent.topP ?? undefined,
        presencePenalty: agent.presencePenalty ?? undefined,
        frequencyPenalty: agent.frequencyPenalty ?? undefined,
        // `{ id } as ...` stub forms FK references without loading the row.
        model: refs.modelId ? ({ id: refs.modelId } as AgentEntity['model']) : undefined,
        skills: refs.skillIds.map((id) => ({ id }) as SkillEntity),
      }),
    );

    for (const toolRef of agent.toolRefs) {
      const tool = await this.packagesResource.findToolByName(toolRef.toolName);
      if (!tool) continue;
      await permissionRepo.save(
        permissionRepo.create({
          agentId: saved.id,
          toolId: tool.id,
        }),
      );
    }

    this.logger.info(`completed id=${saved.id}`);
    return { id: saved.id };
  }
}
