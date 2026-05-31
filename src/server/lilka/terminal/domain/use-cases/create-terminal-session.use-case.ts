import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TerminalPathValidatorContract } from '../contracts/terminal-path-validator.contract';
import type { TerminalSession } from '../entities/terminal-session.entity';
import { TERMINAL_SESSION_POLICY, type TerminalSessionPolicy } from '../policies/terminal-session.policy';
import { TerminalSessionService } from '../services/terminal-session.service';

@Injectable()
export class CreateTerminalSessionUseCase {
  constructor(
    private readonly terminalSessionService: TerminalSessionService,
    private readonly pathValidator: TerminalPathValidatorContract,
    @InjectPinoLogger(CreateTerminalSessionUseCase.name)
    private readonly logger: PinoLogger,
    @Optional()
    @Inject(TERMINAL_SESSION_POLICY)
    _policy?: Partial<TerminalSessionPolicy>,
  ) {}

  async execute(options: { cols: number; rows: number; cwd: string }): Promise<TerminalSession> {
    this.logger.info(`Creating terminal session (cols=${options.cols}, rows=${options.rows})`);
    const trimmedCwd = options.cwd.trim();
    if (!trimmedCwd) {
      throw new BadRequestException('Terminal cwd is required');
    }
    const cwd = await this.pathValidator.validatePath(trimmedCwd);
    return this.terminalSessionService.create({ ...options, cwd });
  }
}
