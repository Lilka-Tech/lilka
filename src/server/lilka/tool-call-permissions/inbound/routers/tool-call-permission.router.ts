import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { ToolCallPermissionEntity } from '../../domain/entities/tool-call-permission.entity';
import { GiveToolCallPermissionUseCase } from '../../domain/use-cases/give-tool-call-permission.use-case';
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
    this.logger.info(`Giving tool call permission for agent ${data.agentId}`);

    const entity = new ToolCallPermissionEntity();
    entity.agentId = data.agentId;
    entity.kind = data.kind;
    if (data.kind === 'tool') {
      entity.toolId = data.toolId;
    } else {
      entity.mcpId = data.mcpId;
    }

    const result = await this.giveToolCallPermissionUseCase.execute(entity);

    return result;
  }

  @Mutation({
    input: RemoveToolCallPermissionSchema,
    output: z.boolean(),
  })
  async removeToolCallPermission(@Input() data: RemoveToolCallPermissionInput): Promise<boolean> {
    this.logger.info(`Removing tool call permission for agent ${data.agentId}`);

    const entity = new ToolCallPermissionEntity();
    entity.agentId = data.agentId;
    entity.kind = data.kind;
    if (data.kind === 'tool') {
      entity.toolId = data.toolId;
    } else {
      entity.mcpId = data.mcpId;
    }

    await this.removeToolCallPermissionUseCase.execute(entity);

    return true;
  }
}
