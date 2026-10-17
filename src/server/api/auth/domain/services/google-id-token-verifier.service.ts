import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createRemoteJWKSet, type JWTPayload, jwtVerify } from 'jose';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

export interface VerifiedGoogleIdentity {
  externalIdentity: string;
  displayName: string;
  email: string;
  avatarUrl: string | null;
}

interface GoogleUserPayload extends JWTPayload {
  name?: string;
  email?: string;
  picture?: string;
  // biome-ignore lint/style/useNamingConvention: Google JWT payload schema
  email_verified?: boolean;
}

/** Called only after cryptographic issuer/audience verification. */
export function verifiedGoogleIdentityFromClaims(payload: GoogleUserPayload): VerifiedGoogleIdentity {
  if (payload.email_verified !== true || typeof payload.email !== 'string' || !payload.email.trim())
    throw new UnauthorizedException('Google account email is not verified');
  const externalIdentity = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!externalIdentity) throw new UnauthorizedException('Google ID token is missing subject');
  return {
    externalIdentity,
    displayName: typeof payload.name === 'string' && payload.name.trim() ? payload.name : 'User',
    email: payload.email.trim(),
    avatarUrl: typeof payload.picture === 'string' ? payload.picture : null,
  };
}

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
