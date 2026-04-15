import { Injectable } from '@nestjs/common';
import { type Tool, tool } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { ToolServiceContract } from '../../domain/contracts/tool-service.contract';
import type { ToolEntity } from '../../domain/entities/tool.entity';
import { CreateToolUseCase } from '../../domain/use-cases/create-tool.use-case';
import { DeleteToolUseCase } from '../../domain/use-cases/delete-tool.use-case';
import { QueryToolByIdUseCase } from '../../domain/use-cases/query-tool-by-id.use-case';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';
import { UpdateToolUseCase } from '../../domain/use-cases/update-tool.use-case';
import { ToolRegistryAdapter } from './tool.registry.adapter';

@Injectable()
export class ToolAdapter extends ToolServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryToolsUseCase: QueryToolsUseCase,
    private readonly queryToolByIdUseCase: QueryToolByIdUseCase,
    private readonly createToolUseCase: CreateToolUseCase,
    private readonly updateToolUseCase: UpdateToolUseCase,
    private readonly deleteToolUseCase: DeleteToolUseCase,
    private readonly toolRegistry: ToolRegistryAdapter,
  ) {
    super();
    this.logger.setContext(ToolAdapter.name);
  }

  async findAll(): Promise<Result<ToolEntity[]>> {
    this.logger.info('Fetching all tools via adapter');
    return ResultHelper.wrap(this.queryToolsUseCase.execute());
  }

  async findById(id: string): Promise<Result<ToolEntity>> {
    this.logger.info(`Fetching tool ${id} via adapter`);
    const tool = await this.queryToolByIdUseCase.execute(id);
    if (!tool) {
      return ResultHelper.fail(new Error(`Tool ${id} not found`));
    }
    return ResultHelper.ok(tool);
  }

  async findByGroup(groupId: string): Promise<Result<ToolEntity[]>> {
    this.logger.info(`Fetching tools for group ${groupId} via adapter`);
    return ResultHelper.wrap(this.queryToolsUseCase.execute({ groupId }));
  }

  async create(data: Partial<ToolEntity>): Promise<Result<ToolEntity>> {
    this.logger.info('Creating tool via adapter');
    return ResultHelper.wrap(this.createToolUseCase.execute(data));
  }

  async update(id: string, data: Partial<ToolEntity>): Promise<Result<ToolEntity>> {
    this.logger.info(`Updating tool ${id} via adapter`);
    const result = await this.updateToolUseCase.execute(id, data);
    if (!result) {
      return ResultHelper.fail(new Error(`Tool ${id} not found for update`));
    }
    return ResultHelper.ok(result);
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.info(`Deleting tool ${id} via adapter`);
    return ResultHelper.wrap(this.deleteToolUseCase.execute(id));
  }

  buildTools(agent: { toolPermissions?: any[] }) {
    if (!agent.toolPermissions?.length) return undefined;
    this.logger.info(`Building ${agent.toolPermissions.length} tools for agent`);

    // Vercel AI SDK's ToolSet is defined with `Tool<any, any>` — matching that shape here
    // is required so the adapter's output is assignable to `ToolSet`.
    const result: Record<string, Tool<any, any>> = {};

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
