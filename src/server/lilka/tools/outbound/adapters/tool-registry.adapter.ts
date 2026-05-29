import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import type { ToolDefinition } from '../../domain/types/tool.types';
import { SubagentTools } from '../registry/tools/ai-specific-tools/subagent.config';
import { DirToolsProvider } from '../registry/tools/file-system-tools/dir.config';
import { FileOpsToolsProvider } from '../registry/tools/file-system-tools/file-ops.config';
import { FileReadToolsProvider } from '../registry/tools/file-system-tools/file-read.config';
import { FileWriteToolsProvider } from '../registry/tools/file-system-tools/file-write.config';
import { HttpToolsProvider } from '../registry/tools/general-tools/http.tool';
import { JsonTools } from '../registry/tools/general-tools/json.tool';
import { MathTools } from '../registry/tools/general-tools/math.tool';
import { GitToolsProvider } from '../registry/tools/git-tools/git.tool';

@Injectable()
export class ToolRegistryAdapter implements ToolRegistryContract {
  private readonly tools: Record<string, ToolDefinition>;

  constructor(
    @InjectPinoLogger(ToolRegistryAdapter.name)
    private readonly logger: PinoLogger,
    private readonly httpToolsProvider: HttpToolsProvider,
    private readonly fileOpsToolsProvider: FileOpsToolsProvider,
    private readonly fileReadToolsProvider: FileReadToolsProvider,
    private readonly fileWriteToolsProvider: FileWriteToolsProvider,
    private readonly dirToolsProvider: DirToolsProvider,
    private readonly gitToolsProvider: GitToolsProvider,
  ) {
    this.tools = {
      ...this.httpToolsProvider.build(),
      ...JsonTools,
      ...MathTools,
      ...this.fileOpsToolsProvider.build(),
      ...this.fileReadToolsProvider.build(),
      ...this.fileWriteToolsProvider.build(),
      ...this.dirToolsProvider.build(),
      ...this.gitToolsProvider.build(),
      ...SubagentTools,
    };
  }

  get(name: string): ToolDefinition | undefined {
    this.logger.info(`name=${name}`);
    try {
      const result = this.tools[name];
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return undefined;
    }
  }

  getAll(): Record<string, ToolDefinition> {
    this.logger.info(`input=`);
    try {
      const result = { ...this.tools };
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return {};
    }
  }

  register(name: string, definition: ToolDefinition): void {
    this.logger.info(`name=${name}`);
    try {
      this.tools[name] = definition;
      this.logger.info(`completed`);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
    }
  }

  unregister(name: string): void {
    this.logger.info(`name=${name}`);
    try {
      delete this.tools[name];
      this.logger.info(`completed`);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
    }
  }

  values(): ToolDefinition[] {
    return Object.values(this.tools);
  }
}
