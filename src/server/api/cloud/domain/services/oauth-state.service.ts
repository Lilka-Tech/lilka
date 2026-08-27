import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface CloudOauthState {
  tenantId: string;
  connectorId: string;
  actorId: string;
  expiresAt: number;
  nonce: string;
}

export class CloudOauthStateService {
  private refreshLocks = new Map<string, Promise<unknown>>();
  constructor(private readonly signingKey: Buffer) {
    if (signingKey.length < 32) throw new Error('OAuth state signing key must contain at least 32 bytes');
  }
  issue(input: Omit<CloudOauthState, 'expiresAt' | 'nonce'>, ttlMs = 300_000): string {
    const payload: CloudOauthState = { ...input, expiresAt: Date.now() + ttlMs, nonce: randomBytes(16).toString('base64url') };
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${encoded}.${this.sign(encoded)}`;
  }
  verify(token: string, expectedTenantId: string): CloudOauthState {
    const [encoded, signature] = token.split('.');
    if (!encoded || !signature) throw new Error('Invalid OAuth state');
    const expected = Buffer.from(this.sign(encoded));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new Error('Invalid OAuth state');
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as CloudOauthState;
    if (payload.tenantId !== expectedTenantId || payload.expiresAt <= Date.now()) throw new Error('Invalid OAuth state scope');
    return payload;
  }
  refreshOnce<T>(connectionId: string, refresh: () => Promise<T>): Promise<T> {
    const existing = this.refreshLocks.get(connectionId) as Promise<T> | undefined;
    if (existing) return existing;
    const pending = refresh().finally(() => this.refreshLocks.delete(connectionId));
    this.refreshLocks.set(connectionId, pending);
    return pending;
  }
  private sign(value: string) {
    return createHmac('sha256', this.signingKey).update(value).digest('base64url');
  }
}
