import { Injectable } from '@nestjs/common';
import { type Tool, tool } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import type { AgentEntity } from '@/server/modules/lilka/agents/domain/entities/agent.entity';
import { ToolRegistry } from '@/server/modules/lilka/tools/outbound/ports/tool.registry';

@Injectable()
export class ToolAdapter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly toolRegistry: ToolRegistry,
  ) {}

  buildTools(agent: AgentEntity) {
    if (!agent.toolPermissions?.length) return undefined;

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

            try {
              return await handler.execute!(args);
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

  private buildZodSchema(schema: any): Record<string, z.ZodType> {
    if (!schema || schema.type !== 'object' || !schema.properties) return {};

    const shape: Record<string, z.ZodType> = {};
    const required = new Set(schema.required || []);

    for (const [key, value] of Object.entries<any>(schema.properties)) {
      shape[key] = this.schemaToZod(value, required.has(key));
    }

    return shape;
  }

  private schemaToZod(prop: any, isRequired: boolean): z.ZodType {
    let zodType: z.ZodType;

    switch (prop.type) {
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
        zodType = z.array(this.schemaToZod(prop.items || { type: 'string' }, true));
        break;
      case 'object':
        zodType = z.object(this.buildZodSchema(prop));
        break;
      default:
        zodType = z.unknown();
    }

    if (prop.enum) {
      zodType = z.enum(prop.enum as [string, ...string[]]);
    }

    return isRequired ? zodType : zodType.optional();
  }
}
