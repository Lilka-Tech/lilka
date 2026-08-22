import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { QueryToolsUseCase } from '@/server/lilka/tools/domain/use-cases/query-tools.use-case';
import {
  PROGRESSIVE_MCP_INSTRUCTIONS_NAME,
  PROGRESSIVE_SKILL_INSTRUCTIONS_NAME,
  PROGRESSIVE_TOOL_INSTRUCTIONS_NAME,
} from '@/server/lilka/tools/outbound/tools/runtime';
import { ProgressiveInstructionContract } from '../../domain/contracts/progressive-instruction.contract';

export { PROGRESSIVE_MCP_INSTRUCTIONS_NAME, PROGRESSIVE_SKILL_INSTRUCTIONS_NAME, PROGRESSIVE_TOOL_INSTRUCTIONS_NAME };

@Injectable()
export class ProgressiveInstructionAdapter implements ProgressiveInstructionContract {
  constructor(
    @InjectPinoLogger(ProgressiveInstructionAdapter.name)
    private readonly logger: PinoLogger,
    private readonly queryToolsUseCase: QueryToolsUseCase,
  ) {}

  async queryToolInstructions(): Promise<string> {
    return this.queryInstruction(PROGRESSIVE_TOOL_INSTRUCTIONS_NAME);
  }

  async querySkillInstructions(): Promise<string> {
    return this.queryInstruction(PROGRESSIVE_SKILL_INSTRUCTIONS_NAME);
  }

  async queryMcpInstructions(): Promise<string> {
    return this.queryInstruction(PROGRESSIVE_MCP_INSTRUCTIONS_NAME);
  }

  private async queryInstruction(name: string): Promise<string> {
    this.logger.debug(`input=${JSON.stringify({ name })}`);
    const [tool] = await this.queryToolsUseCase.execute({ name });
    const instruction = tool?.description?.trim() ?? '';
    this.logger.debug(`completed=${JSON.stringify({ name, found: Boolean(instruction), length: instruction.length })}`);
    return instruction;
  }
}
