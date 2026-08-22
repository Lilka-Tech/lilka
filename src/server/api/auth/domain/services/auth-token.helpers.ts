import { createHash, randomBytes } from 'node:crypto';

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
