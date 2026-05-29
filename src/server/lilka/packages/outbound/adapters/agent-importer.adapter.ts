import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { PackageAgent } from '@/server/lilka/packages/domain/types/package.types';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentImporterContract, type AgentImporterRefs } from '../../domain/contracts/agent-importer.contract';
import { PackageResourceContract } from '../../domain/contracts/package-resource.contract';
import type { TransactionContext } from '../../domain/contracts/transaction-context.type';
import { NameResolverService } from '../../domain/services/name-resolver.service';

@Injectable()
export class AgentImporterAdapter implements AgentImporterContract {
  constructor(
    @InjectPinoLogger(AgentImporterAdapter.name)
    private readonly logger: PinoLogger,
    private readonly nameResolver: NameResolverService,
    private readonly packagesResource: PackageResourceContract,
  ) {}

  async importAgent(agent: PackageAgent, ctx: TransactionContext, refs: AgentImporterRefs): Promise<{ id: string }> {
    this.logger.info(`input=${JSON.stringify({ name: agent.name, skills: refs.skillIds.length, tools: agent.toolRefs.length })}`);
    const agentRepo = ctx.getRepository(AgentEntity);
    const permissionRepo = ctx.getRepository(ToolCallPermissionEntity);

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
          kind: ToolCallPermissionKind.TOOL,
          toolId: tool.id as UUID,
          mcpId: null,
        }),
      );
    }

    this.logger.info(`completed id=${saved.id}`);
    return { id: saved.id };
  }
}
