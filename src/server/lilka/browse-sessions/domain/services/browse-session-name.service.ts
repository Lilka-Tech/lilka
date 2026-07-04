import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { CreateBrowseSessionInput } from '../types/browse-session.types';

@Injectable()
export class BrowseSessionNameService {
  build(input: CreateBrowseSessionInput): string {
    const scopeId = input.agentId ?? input.agencyId ?? input.projectId ?? 'user';
    const raw = `${input.scope}:${scopeId}:${input.name}`;
    const hash = createHash('sha256').update(raw).digest('hex').slice(0, 12);
    return `lilka-${input.scope}-${this.slug(input.name)}-${hash}`.slice(0, 80);
  }

  private slug(value: string): string {
    const slug = value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return slug || 'session';
  }
}
