import { createHash, randomBytes } from 'node:crypto';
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
  email_verified?: boolean;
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
      });
      const googlePayload = payload as GoogleUserPayload;
      if (googlePayload.email_verified === false) {
        throw new UnauthorizedException('Google account email is not verified');
      }

      const externalIdentity = googlePayload.sub ?? null;
      if (!externalIdentity) {
        throw new UnauthorizedException('Google ID token is missing subject');
      }

      return {
        externalIdentity,
        displayName: googlePayload.name ?? 'User',
        email: googlePayload.email ?? '',
        avatarUrl: googlePayload.picture ?? null,
      };
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      this.logger.warn(`Google ID token verification failed: ${(err as Error).message}`);
      throw new UnauthorizedException('Invalid Google ID token');
    }
  }
}

export function hashAuthToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateRefreshToken(): string {
  return randomBytes(48).toString('base64url');
}

export function getRefreshTokenTtlMs(): number {
  const days = Number.parseInt(process.env.API_REFRESH_TOKEN_TTL_DAYS ?? '7', 10);
  if (!Number.isFinite(days) || days <= 0) {
    throw new Error('API_REFRESH_TOKEN_TTL_DAYS must be a positive integer.');
  }
  return days * 24 * 60 * 60 * 1000;
}

export function getAccessTokenTtl(): string {
  return process.env.API_ACCESS_TOKEN_TTL ?? '15m';
}

export function getAccessTokenTtlSeconds(): number {
  const ttl = getAccessTokenTtl();
  const match = ttl.match(/^(\d+)([smhd])$/);
  if (!match) {
    throw new Error(`Invalid API_ACCESS_TOKEN_TTL value: ${ttl}`);
  }

  const amount = Number.parseInt(match[1], 10);
  const unit = match[2];
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  return amount * multipliers[unit];
}
