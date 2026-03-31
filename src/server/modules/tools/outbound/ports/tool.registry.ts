import { Injectable } from '@nestjs/common';
import { DirTools } from './tools/dir.tools';
import { FileOpsTools } from './tools/file-ops.tools';
import { FileReadTools } from './tools/file-read.tools';
import { FileWriteTools } from './tools/file-write.tools';
import { GitTools } from './tools/git.tool';
import { HttpTools } from './tools/http.tool';
import { JsonTools } from './tools/json.tool';
import { MathTools } from './tools/math.tool';
import { SubagentTools } from './tools/subagent.tools';
import type { ToolDefinition } from './tools/types/tool.type';

@Injectable()
export class ToolRegistry {
  private readonly tools: Record<string, ToolDefinition> = {
    ...HttpTools,
    ...JsonTools,
    ...MathTools,
    ...FileOpsTools,
    ...FileReadTools,
    ...FileWriteTools,
    ...DirTools,
    ...GitTools,
    ...SubagentTools,
  };

  get(name: string): ToolDefinition | undefined {
    return this.tools[name];
  }

  getAll(): Record<string, ToolDefinition> {
    return { ...this.tools };
  }

  register(name: string, definition: ToolDefinition): void {
    this.tools[name] = definition;
  }

  unregister(name: string): void {
    delete this.tools[name];
  }

  values(): ToolDefinition[] {
    return Object.values(this.tools);
  }
}
