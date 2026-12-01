import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createRemoteJWKSet, type JWTPayload, jwtVerify } from 'jose';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { type GoogleUserPayload, type VerifiedGoogleIdentity, verifiedGoogleIdentityFromClaims } from './google-id-token-verifier.helpers';

export { type GoogleUserPayload, type VerifiedGoogleIdentity, verifiedGoogleIdentityFromClaims } from './google-id-token-verifier.helpers';

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

@Injectable()
export class GoogleIdTokenVerifierService {
  private readonly googleClientId: string | undefined;
  private readonly jwks: ReturnType<typeof createRemoteJWKSet> | null;

  constructor(
    @InjectPinoLogger(GoogleIdTokenVerifierService.name)
    private readonly logger: PinoLogger,
  ) {
    this.googleClientId = process.env.GOOGLE_CLIENT_ID;
    this.jwks = this.googleClientId ? createRemoteJWKSet(new URL(GOOGLE_JWKS_URL)) : null;
  }

  async verify(idToken: string): Promise<VerifiedGoogleIdentity> {
    if (!this.jwks || !this.googleClientId) {
      throw new UnauthorizedException('Google auth is not configured');
    }

    try {
      const { payload } = await jwtVerify(idToken, this.jwks, {
        issuer: GOOGLE_ISSUERS,
        audience: this.googleClientId,
        algorithms: ['RS256'],
        requiredClaims: ['sub', 'exp', 'iat', 'email', 'email_verified'],
      });
      return verifiedGoogleIdentityFromClaims(payload);
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      this.logger.warn('Google ID token verification failed');
      throw new UnauthorizedException('Invalid Google ID token');
    }
  }
}

export { generateRefreshToken, getAccessTokenTtl, getAccessTokenTtlSeconds, getRefreshTokenTtlMs, hashAuthToken } from './auth-token.helpers';
