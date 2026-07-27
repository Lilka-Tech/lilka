import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AuthSessionRepository } from '../repositories/auth-session.repository';
import { hashAuthToken } from '../services/google-id-token-verifier.service';

@Injectable()
export class SignOutUseCase {
  constructor(
    @InjectPinoLogger(SignOutUseCase.name)
    private readonly logger: PinoLogger,
    private readonly sessions: AuthSessionRepository,
  ) {}

  async execute(refreshToken: string): Promise<void> {
    this.logger.info('Signing out auth session');
    const session = await this.sessions.findActiveByTokenHash(hashAuthToken(refreshToken));
    if (!session) return;
    await this.sessions.revokeSession(session.id, new Date());
  }
}
