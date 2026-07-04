import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BrowseSessionRepository } from '../repositories/browse-session.repository';

@Injectable()
export class QueryBrowseSessionByIdUseCase {
  constructor(
    private readonly repository: BrowseSessionRepository,
    @InjectPinoLogger(QueryBrowseSessionByIdUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string) {
    this.logger.info(`input=${id}`);
    const result = await this.repository.findById(id);
    this.logger.info(`completed found=${Boolean(result)}`);
    return result;
  }
}
