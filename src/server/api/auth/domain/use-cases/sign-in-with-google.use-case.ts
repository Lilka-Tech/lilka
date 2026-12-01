import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TenantRepository } from '../../../tenancy/domain/repositories/tenant.repository';
import { GetOrCreateUserUseCase } from '../../../users/domain/use-cases/get-or-create-user.use-case';
import type { AuthSessionResult } from '../dtos/auth-session.result';
import { AuthSessionRepository } from '../repositories/auth-session.repository';
import { ApiAccessTokenService } from '../services/api-access-token.service';
import {
  GoogleIdTokenVerifierService,
  generateRefreshToken,
  getAccessTokenTtlSeconds,
  getRefreshTokenTtlMs,
  hashAuthToken,
  type VerifiedGoogleIdentity,
} from '../services/google-id-token-verifier.service';

@Injectable()
export class SignInWithGoogleUseCase {
  constructor(
    @InjectPinoLogger(SignInWithGoogleUseCase.name)
    private readonly logger: PinoLogger,
    private readonly googleVerifier: GoogleIdTokenVerifierService,
    private readonly accessTokens: ApiAccessTokenService,
    private readonly sessions: AuthSessionRepository,
    private readonly getOrCreateUser: GetOrCreateUserUseCase,
    @Optional() private readonly tenants?: TenantRepository,
  ) {}

  async execute(idToken: string): Promise<AuthSessionResult> {
    this.logger.info('Signing in with Google ID token');
    const identity = await this.googleVerifier.verify(idToken);
    return this.executeVerifiedIdentity(identity);
  }

  /** Internal handoff only: callers must obtain identity from Google verification. */
  async executeVerifiedIdentity(identity: VerifiedGoogleIdentity): Promise<AuthSessionResult> {
    const user = await this.getOrCreateUser.execute(identity.externalIdentity, identity.displayName, identity.email, identity.avatarUrl);
    await this.tenants?.ensurePersonal(user.id, user.displayName);

    return this.issueSession({
      sub: identity.externalIdentity,
      name: identity.displayName,
      email: identity.email,
      picture: identity.avatarUrl ?? undefined,
      userId: user.id,
    });
  }

  private async issueSession(input: { sub: string; name: string; email: string; picture?: string; userId: string }): Promise<AuthSessionResult> {
    const refreshToken = generateRefreshToken();
    const refreshExpiresAt = new Date(Date.now() + getRefreshTokenTtlMs());
    await this.sessions.createSession({
      userId: input.userId,
      tokenHash: hashAuthToken(refreshToken),
      expiresAt: refreshExpiresAt,
    });

    const accessToken = await this.accessTokens.signAccessToken({
      sub: input.sub,
      name: input.name,
      email: input.email,
      picture: input.picture,
    });

    const refreshExpiresIn = Math.floor(getRefreshTokenTtlMs() / 1000);
    return {
      accessToken,
      refreshToken,
      expiresIn: getAccessTokenTtlSeconds(),
      refreshExpiresIn,
      user: {
        sub: input.sub,
        name: input.name,
        email: input.email,
        picture: input.picture ?? null,
      },
    };
  }
}
