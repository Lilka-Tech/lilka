import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AuthSessionResult } from '../dtos/auth-session.result';
import { AuthSessionRepository } from '../repositories/auth-session.repository';
import { ApiAccessTokenService } from '../services/api-access-token.service';
import { generateRefreshToken, getAccessTokenTtlSeconds, getRefreshTokenTtlMs, hashAuthToken } from '../services/google-id-token-verifier.service';

@Injectable()
export class RefreshAuthSessionUseCase {
  constructor(
    @InjectPinoLogger(RefreshAuthSessionUseCase.name)
    private readonly logger: PinoLogger,
    private readonly sessions: AuthSessionRepository,
    private readonly accessTokens: ApiAccessTokenService,
  ) {}

  async execute(refreshToken: string): Promise<AuthSessionResult> {
    this.logger.info('Refreshing auth session');
    const session = await this.sessions.findActiveByTokenHash(hashAuthToken(refreshToken));
    if (!session?.user) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const now = new Date();
    await this.sessions.revokeSession(session.id, now);

    const nextRefreshToken = generateRefreshToken();
    const refreshExpiresAt = new Date(Date.now() + getRefreshTokenTtlMs());
    await this.sessions.createSession({
      userId: session.userId,
      tokenHash: hashAuthToken(nextRefreshToken),
      expiresAt: refreshExpiresAt,
    });

    const accessToken = await this.accessTokens.signAccessToken({
      sub: session.user.externalIdentity,
      name: session.user.displayName,
      email: session.user.email,
      picture: session.user.avatarUrl ?? undefined,
    });

    return {
      accessToken,
      refreshToken: nextRefreshToken,
      expiresIn: getAccessTokenTtlSeconds(),
      refreshExpiresIn: Math.floor(getRefreshTokenTtlMs() / 1000),
      user: {
        sub: session.user.externalIdentity,
        name: session.user.displayName,
        email: session.user.email,
        picture: session.user.avatarUrl,
      },
    };
  }
}
