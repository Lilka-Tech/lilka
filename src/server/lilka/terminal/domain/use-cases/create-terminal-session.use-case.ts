import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FileValidationService } from '@/server/lilka/filesystem/domain/services/file-validation.service';
import type { TerminalSession } from '../entities/terminal-session.entity';
import { TerminalSessionService } from '../services/terminal-session.service';

@Injectable()
export class CreateTerminalSessionUseCase {
  constructor(
    private readonly terminalSessionService: TerminalSessionService,
    private readonly fileValidationService: FileValidationService,
    @InjectPinoLogger(CreateTerminalSessionUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(options: { cols: number; rows: number; cwd: string }): Promise<TerminalSession> {
    this.logger.info(`Creating terminal session (cols=${options.cols}, rows=${options.rows})`);
    const trimmedCwd = options.cwd.trim();
    if (!trimmedCwd) {
      throw new BadRequestException('Terminal cwd is required');
    }
    const cwd = await this.fileValidationService.validatePath(trimmedCwd);
    return this.terminalSessionService.create({ ...options, cwd });
  }
}
