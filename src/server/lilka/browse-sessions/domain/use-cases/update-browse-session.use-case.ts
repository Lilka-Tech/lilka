import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BrowseSessionRepository } from '../repositories/browse-session.repository';
import { MAX_BROWSE_REFRESH_INTERVAL_MINUTES, MIN_BROWSE_REFRESH_INTERVAL_MINUTES, type UpdateBrowseSessionInput } from '../types/browse-session.types';

@Injectable()
export class UpdateBrowseSessionUseCase {
  constructor(
    private readonly repository: BrowseSessionRepository,
    @InjectPinoLogger(UpdateBrowseSessionUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: UpdateBrowseSessionInput) {
    this.logger.debug(`input=${JSON.stringify({ id: input.id })}`);
    if (input.name !== undefined && !input.name.trim()) throw new Error('Browse session name is required');
    if (input.refreshIntervalMinutes !== undefined) {
      const interval = input.refreshIntervalMinutes;
      if (!Number.isInteger(interval) || interval < MIN_BROWSE_REFRESH_INTERVAL_MINUTES || interval > MAX_BROWSE_REFRESH_INTERVAL_MINUTES) {
        throw new Error(`refreshIntervalMinutes must be between ${MIN_BROWSE_REFRESH_INTERVAL_MINUTES} and ${MAX_BROWSE_REFRESH_INTERVAL_MINUTES}`);
      }
    }
    const result = await this.repository.update({
      ...input,
      name: input.name?.trim(),
      refreshUrl: input.refreshUrl?.trim() || input.refreshUrl,
    });
    this.logger.debug(`completed found=${Boolean(result)}`);
    return result;
  }
}
