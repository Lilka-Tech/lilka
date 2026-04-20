import { Injectable } from '@nestjs/common';
import { jsonSchema, type ToolSet, tool } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import { ToolDiscoveryService } from '../../domain/services/tool-discovery.service';
import { DiscoveryTools, EXECUTE_TOOL_SCHEMA, SEARCH_TOOLS_SCHEMA } from '../registry/tools/discovery-tools/discovery.config';

@Injectable()
export class DiscoveryToolSetBuilder {
  constructor(
    private readonly logger: PinoLogger,
    private readonly discoveryService: ToolDiscoveryService,
  ) {}

  build(permittedNames: string[]): ToolSet {
    this.logger.info(`input=permittedNames.length=${permittedNames.length}`);
    return {
      // biome-ignore lint/style/useNamingConvention: external LLM tool name exposed to the agent
      search_tools: tool({
        description: DiscoveryTools.search_tools.description,
        inputSchema: jsonSchema(SEARCH_TOOLS_SCHEMA),
        execute: async ({ query, include_schema }) => this.discoveryService.search(query, include_schema ?? false, permittedNames),
      }),
      // biome-ignore lint/style/useNamingConvention: external LLM tool name exposed to the agent
      execute_tool: tool({
        description: DiscoveryTools.execute_tool.description,
        inputSchema: jsonSchema(EXECUTE_TOOL_SCHEMA),
        execute: async ({ name, args }) => this.discoveryService.execute(name, args ?? {}, permittedNames),
      }),
    };
  }
}
