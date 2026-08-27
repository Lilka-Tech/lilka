import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';

@Injectable()
export class WebhookSecurityService {
  generateSecret(): string {
    return `whsec_${randomBytes(32).toString('base64url')}`;
  }

  hashSecret(secret: string): string {
    return createHash('sha256').update(secret).digest('hex');
  }

  matchesSecret(secret: string, expectedHash: string): boolean {
    const actual = Buffer.from(this.hashSecret(secret));
    const expected = Buffer.from(expectedHash);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  sign(secret: string, timestamp: number, rawBody: string): string {
    return `v1=${createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')}`;
  }

  verifySignature(secret: string, timestamp: number, rawBody: string, signature: string, now = Date.now()): boolean {
    if (Math.abs(now - timestamp * 1000) > 5 * 60_000) return false;
    const expected = Buffer.from(this.sign(secret, timestamp, rawBody));
    const actual = Buffer.from(signature);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }
}
