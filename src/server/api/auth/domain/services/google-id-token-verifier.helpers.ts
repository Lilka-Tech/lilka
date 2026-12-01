import { UnauthorizedException } from '@nestjs/common';
import type { JWTPayload } from 'jose';

export interface VerifiedGoogleIdentity {
  externalIdentity: string;
  displayName: string;
  email: string;
  avatarUrl: string | null;
}

export interface GoogleUserPayload extends JWTPayload {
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
