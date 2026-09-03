import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BrowseSessionRepository } from '../repositories/browse-session.repository';
import type { BrowseSessionQuery } from '../types/browse-session.types';

@Injectable()
export class QueryBrowseSessionsUseCase {
  constructor(
    private readonly repository: BrowseSessionRepository,
    @InjectPinoLogger(QueryBrowseSessionsUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input?: BrowseSessionQuery) {
    this.logger.debug(`input=${JSON.stringify(input ?? {})}`);
    const result = await this.repository.findAll(input);
    this.logger.debug(`completed count=${result.length}`);
    return result;
  }
}
