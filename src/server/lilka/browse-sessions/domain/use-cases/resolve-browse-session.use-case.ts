import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BrowseSessionRepository } from '../repositories/browse-session.repository';
import type { BrowseSessionContext } from '../types/browse-session.types';

@Injectable()
export class ResolveBrowseSessionUseCase {
  constructor(
    private readonly repository: BrowseSessionRepository,
    @InjectPinoLogger(ResolveBrowseSessionUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: { sessionId?: string | null; context?: BrowseSessionContext | null }) {
    this.logger.debug(`input=${JSON.stringify({ sessionId: input.sessionId, context: input.context })}`);
    if (input.sessionId) {
      const session = await this.repository.findById(input.sessionId);
      if (!session) throw new Error(`Browse session "${input.sessionId}" not found`);
      this.logger.debug(`completed id=${session.id}`);
      return session;
    }

    const context = input.context ?? {};
    const candidates = [
      context.agentId ? { scope: 'agent' as const, agentId: context.agentId } : null,
      context.agencyId ? { scope: 'agency' as const, agencyId: context.agencyId } : null,
      context.projectId ? { scope: 'project' as const, projectId: context.projectId } : null,
      { scope: 'user' as const },
    ].filter((item): item is NonNullable<typeof item> => Boolean(item));

    for (const candidate of candidates) {
      const session = await this.repository.findDefault(candidate);
      if (session) {
        this.logger.debug(`completed id=${session.id}`);
        return session;
      }
    }

    throw new Error('No default browse session found for the current context');
  }
}
