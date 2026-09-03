import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BrowseSessionRepository } from '../repositories/browse-session.repository';
import { BrowseSessionNameService } from '../services/browse-session-name.service';
import { type CreateBrowseSessionInput, MAX_BROWSE_REFRESH_INTERVAL_MINUTES, MIN_BROWSE_REFRESH_INTERVAL_MINUTES } from '../types/browse-session.types';

@Injectable()
export class CreateBrowseSessionUseCase {
  constructor(
    private readonly repository: BrowseSessionRepository,
    private readonly nameService: BrowseSessionNameService,
    @InjectPinoLogger(CreateBrowseSessionUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: CreateBrowseSessionInput) {
    this.logger.debug(`input=${JSON.stringify({ name: input.name, scope: input.scope, target: input.target })}`);
    this.assertValid(input);
    const session = await this.repository.create({
      ...input,
      name: input.name.trim(),
      target: input.target ?? 'local',
      headless: input.headless ?? true,
      refreshIntervalMinutes: input.refreshIntervalMinutes ?? 30,
      refreshUrl: input.refreshUrl?.trim() || null,
      cliSessionName: this.nameService.build(input),
    });
    this.logger.debug(`completed id=${session.id}`);
    return session;
  }

  private assertValid(input: CreateBrowseSessionInput): void {
    if (!input.name.trim()) throw new Error('Browse session name is required');
    if (input.scope === 'project' && !input.projectId) throw new Error('projectId is required for project scoped browse sessions');
    if (input.scope === 'agency' && !input.agencyId) throw new Error('agencyId is required for agency scoped browse sessions');
    if (input.scope === 'agent' && !input.agentId) throw new Error('agentId is required for agent scoped browse sessions');
    if (input.target === 'cdp' && !input.cdp?.trim()) throw new Error('cdp is required for cdp browse sessions');
    const interval = input.refreshIntervalMinutes ?? 30;
    if (!Number.isInteger(interval) || interval < MIN_BROWSE_REFRESH_INTERVAL_MINUTES || interval > MAX_BROWSE_REFRESH_INTERVAL_MINUTES) {
      throw new Error(`refreshIntervalMinutes must be between ${MIN_BROWSE_REFRESH_INTERVAL_MINUTES} and ${MAX_BROWSE_REFRESH_INTERVAL_MINUTES}`);
    }
  }
}
