import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';

/** Keeps protected Action output out of traces while a context plan is assembled. */
@Injectable()
export class HookContentStore {
  private readonly content = new Map<string, string>();

  put(value: string): string {
    const reference = `hook-content:${randomUUID()}`;
    this.content.set(reference, value);
    return reference;
  }

  take(reference: string): string {
    const value = this.content.get(reference);
    if (value === undefined) throw new Error('HOOK_CONTENT_REFERENCE_UNAVAILABLE');
    this.content.delete(reference);
    return value;
  }
}
