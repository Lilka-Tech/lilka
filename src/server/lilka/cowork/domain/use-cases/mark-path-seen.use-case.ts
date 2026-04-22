import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ScoutCursorRepository } from '../repositories/scout-cursor.repository';

@Injectable()
export class MarkPathSeenUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly cursorRepo: ScoutCursorRepository,
  ) {}

  async execute(path: string): Promise<{ path: string; lastSeenAt: Date }> {
    this.logger.info(`input=${path}`);
    const cursor = await this.cursorRepo.upsert(path, new Date());
    this.logger.info('completed');
    return { path: cursor.path, lastSeenAt: cursor.lastSeenAt };
  }
}
