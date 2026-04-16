import { Injectable } from '@nestjs/common';
import { type ToolSet, tool } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import type { AgentToolPermissionEntity } from '@/server/lilka/agents/domain/entities/agent-tool-permission.entity';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { ToolServiceContract } from '../../domain/contracts/tool-service.contract';
import type { ToolEntity } from '../../domain/entities/tool.entity';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';
import { ToolRegistryAdapter } from './tool-registry.adapter';

@Injectable()
export class ToolAdapter extends ToolServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryToolsUseCase: QueryToolsUseCase,
    private readonly toolRegistry: ToolRegistryAdapter,
  ) {
    super();
  }

  async findByGroup(groupId: string): Promise<Result<ToolEntity[]>> {
    this.logger.info(`groupId=${groupId}`);
    try {
      const result = await this.queryToolsUseCase.execute({ groupId });
      this.logger.info(`completed`);
      return ResultHelper.ok(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  buildTools(agent: { toolPermissions?: AgentToolPermissionEntity[] }): ToolSet | undefined {
    if (!agent.toolPermissions?.length) return undefined;
    this.logger.info(`count=${agent.toolPermissions.length}`);

    const result: ToolSet = {};

    for (const permission of agent.toolPermissions) {
      const singleTool = permission.tool;
      if (!singleTool) continue;

      try {
        const schema = this.buildZodSchema(singleTool.parametersSchema);

        result[singleTool.name] = tool({
          description: singleTool.description,
          inputSchema: z.object(schema),

          execute: async (args) => {
            const handler = this.toolRegistry.get(singleTool.source);

            if (!handler) {
              throw new Error(`Tool source "${singleTool.source}" not found`);
            }

            if (!handler.execute) {
              throw new Error(`Tool source "${singleTool.source}" has no execute handler`);
            }

            try {
              return await handler.execute(args);
            } catch (err) {
              this.logger.error(`Tool ${singleTool.name} execution failed`, err);
              throw err;
            }
          },
        });

        if (permission.needsApproval) {
          result[singleTool.name].needsApproval = true;
        }
      } catch (err) {
        this.logger.warn(`Failed to build tool ${singleTool?.name}`, err);
      }
    }

    return Object.keys(result).length ? result : undefined;
  }

  private buildZodSchema(schema: unknown): Record<string, z.ZodType> {
    if (!schema || typeof schema !== 'object') return {};
    const s = schema as {
      type?: string;
      properties?: Record<string, unknown>;
      required?: string[];
    };
    if (s.type !== 'object' || !s.properties) return {};

    const shape: Record<string, z.ZodType> = {};
    const required = new Set(s.required ?? []);

    for (const [key, value] of Object.entries(s.properties)) {
      shape[key] = this.schemaToZod(value, required.has(key));
    }

    return shape;
  }

  private schemaToZod(prop: unknown, isRequired: boolean): z.ZodType {
    const p = (prop ?? {}) as {
      type?: string;
      items?: unknown;
      enum?: readonly string[];
    };
    let zodType: z.ZodType;

    switch (p.type) {
      case 'string':
        zodType = z.string();
        break;
      case 'number':
        zodType = z.number();
        break;
      case 'integer':
        zodType = z.number().int();
        break;
      case 'boolean':
        zodType = z.boolean();
        break;
      case 'array':
        zodType = z.array(this.schemaToZod(p.items ?? { type: 'string' }, true));
        break;
      case 'object':
        zodType = z.object(this.buildZodSchema(prop));
        break;
      default:
        zodType = z.unknown();
    }

    if (p.enum) {
      zodType = z.enum(p.enum as [string, ...string[]]);
    }

    return isRequired ? zodType : zodType.optional();
  }
}
