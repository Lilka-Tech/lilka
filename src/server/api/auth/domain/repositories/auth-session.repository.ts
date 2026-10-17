import type { AuthSessionEntity } from '../entities/auth-session.entity';

export abstract class AuthSessionRepository {
  abstract createSession(input: { userId: string; tokenHash: string; expiresAt: Date }): Promise<AuthSessionEntity>;
  abstract findActiveByTokenHash(tokenHash: string): Promise<AuthSessionEntity | null>;
  abstract consumeActiveByTokenHash(tokenHash: string, now?: Date): Promise<AuthSessionEntity | null>;
  abstract revokeSession(id: string, revokedAt: Date): Promise<void>;
  abstract revokeAllForUser(userId: string, revokedAt: Date): Promise<void>;
}
