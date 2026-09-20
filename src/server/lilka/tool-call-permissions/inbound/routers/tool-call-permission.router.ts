import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/tool-call-permissions/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { ToolCallPermissionEntity } from '../../domain/entities/tool-call-permission.entity';
import { RemoveToolCallPermissionUseCase } from '../../domain/use-cases/remove-tool-call-permission.use-case';
import type { GiveToolCallPermissionInput, RemoveToolCallPermissionInput } from '../dtos/tool-call-permission.dto';
import { GiveToolCallPermissionSchema, RemoveToolCallPermissionSchema, ToolCallPermissionResponseSchema } from '../dtos/tool-call-permission.dto';

@Router()
export class ToolCallPermissionRouter {
  constructor(
    @InjectPinoLogger(ToolCallPermissionRouter.name)
    private readonly logger: PinoLogger,
    private readonly giveToolCallPermissionUseCase: GiveToolCallPermissionUseCase,
    private readonly removeToolCallPermissionUseCase: RemoveToolCallPermissionUseCase,
  ) {}

  @Mutation({
    input: GiveToolCallPermissionSchema,
    output: ToolCallPermissionResponseSchema,
  })
  async giveToolCallPermission(@Input() data: GiveToolCallPermissionInput): Promise<ToolCallPermissionEntity> {
    this.logger.info(`Giving tool call permission for agent ${data.agentId} (kind: ${data.kind})`);

    const entity = new ToolCallPermissionEntity();
    entity.agentId = data.agentId;
    entity.kind = data.kind;

    if (data.kind === ToolCallPermissionKind.TOOL) {
      entity.toolId = data.toolId;
    } else if (data.kind === ToolCallPermissionKind.MCP) {
      entity.mcpId = data.mcpId;
    } else if (data.kind === ToolCallPermissionKind.ADVISOR) {
      entity.advisorAgentId = data.advisorAgentId;
      entity.advisorPolicy = data.advisorPolicy;
    } else if (data.kind === ToolCallPermissionKind.SKILL) {
      entity.skillId = data.skillId;
    }

    const result = await this.giveToolCallPermissionUseCase.execute(entity);

    return result;
  }

  @Mutation({
    input: RemoveToolCallPermissionSchema,
    output: z.boolean(),
  })
  async removeToolCallPermission(@Input() data: RemoveToolCallPermissionInput): Promise<boolean> {
    this.logger.info(`Removing tool call permission for agent ${data.agentId} (kind: ${data.kind})`);

    const entity = new ToolCallPermissionEntity();
    entity.agentId = data.agentId;
    entity.kind = data.kind;

    if (data.kind === ToolCallPermissionKind.TOOL) {
      entity.toolId = data.toolId;
    } else if (data.kind === ToolCallPermissionKind.MCP) {
      entity.mcpId = data.mcpId;
    } else if (data.kind === ToolCallPermissionKind.ADVISOR) {
      entity.advisorAgentId = data.advisorAgentId;
      entity.advisorPolicy = data.advisorPolicy;
    } else if (data.kind === ToolCallPermissionKind.SKILL) {
      entity.skillId = data.skillId;
    }

    await this.removeToolCallPermissionUseCase.execute(entity);

    return true;
  }
}
