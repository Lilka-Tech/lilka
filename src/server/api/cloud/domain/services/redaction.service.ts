import { Injectable } from '@nestjs/common';

const SENSITIVE = /authorization|cookie|secret|token|api[-_]?key|password/i;

@Injectable()
export class CloudRedactionService {
  sanitize(value: unknown, knownSecrets: string[] = []): unknown {
    if (typeof value === 'string') return knownSecrets.filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[REDACTED]'), value);
    if (Array.isArray(value)) return value.map((item) => this.sanitize(item, knownSecrets));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, SENSITIVE.test(key) ? '[REDACTED]' : this.sanitize(item, knownSecrets)]),
    );
  }
}
