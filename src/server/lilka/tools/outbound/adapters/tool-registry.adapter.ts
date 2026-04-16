import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { HttpFetchContract } from '../../domain/contracts/http-fetch.contract';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import type { ToolDefinition } from '../../domain/types/tool.type';
import { SubagentTools } from '../registry/tools/ai-specific-tools/subagent.config';
import { DirTools } from '../registry/tools/file-system-tools/dir.config';
import { FileOpsTools } from '../registry/tools/file-system-tools/file-ops.config';
import { FileReadTools } from '../registry/tools/file-system-tools/file-read.config';
import { FileWriteTools } from '../registry/tools/file-system-tools/file-write.config';
import { createHttpTools } from '../registry/tools/general-tools/http.tool';
import { JsonTools } from '../registry/tools/general-tools/json.tool';
import { MathTools } from '../registry/tools/general-tools/math.tool';
import { GitTools } from '../registry/tools/git-tools/git.tool';

@Injectable()
export class ToolRegistryAdapter implements ToolRegistryContract {
  private readonly tools: Record<string, ToolDefinition>;

  constructor(
    private readonly logger: PinoLogger,
    private readonly httpFetch: HttpFetchContract,
  ) {
    this.logger.setContext(ToolRegistryAdapter.name);
    this.tools = {
      ...createHttpTools(this.httpFetch),
      ...JsonTools,
      ...MathTools,
      ...FileOpsTools,
      ...FileReadTools,
      ...FileWriteTools,
      ...DirTools,
      ...GitTools,
      ...SubagentTools,
    };
  }

  get(name: string): ToolDefinition | undefined {
    this.logger.info(`Getting tool: ${name}`);
    return this.tools[name];
  }

  getAll(): Record<string, ToolDefinition> {
    this.logger.info('Getting all tools from registry');
    return { ...this.tools };
  }

  register(name: string, definition: ToolDefinition): void {
    this.logger.info(`Registering tool: ${name}`);
    this.tools[name] = definition;
  }

  unregister(name: string): void {
    this.logger.info(`Unregistering tool: ${name}`);
    delete this.tools[name];
  }

  values(): ToolDefinition[] {
    return Object.values(this.tools);
  }
}
