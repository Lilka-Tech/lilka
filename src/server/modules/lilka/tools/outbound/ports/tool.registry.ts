import { Injectable } from '@nestjs/common';

import type { ToolDefinition } from '../../domain/types/tool.type';
import { HttpTools } from '../seed/tools/general-tools/http.tool';
import { JsonTools } from '../seed/tools/general-tools/json.tool';
import { MathTools } from '../seed/tools/general-tools/math.tool';
import { FileOpsTools } from '../seed/tools/file-system-tools/file-ops.tools';
import { FileReadTools } from '../seed/tools/file-system-tools/file-read.tools';
import { FileWriteTools } from '../seed/tools/file-system-tools/file-write.tools';
import { DirTools } from '../seed/tools/file-system-tools/dir.tools';
import { GitTools } from '../seed/tools/git-tools/git.tool';
import { SubagentTools } from '../seed/tools/ai-specific-tools/subagent.tools';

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
