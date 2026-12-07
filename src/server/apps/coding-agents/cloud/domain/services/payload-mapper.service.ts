import { BadRequestException, Injectable } from '@nestjs/common';

const MAX_FIELD_LENGTH = 16_384;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

@Injectable()
export class PayloadMapperService {
  map(payload: Record<string, unknown>, mapping: Record<string, string>): Record<string, unknown> {
    const output: Record<string, unknown> = Object.create(null);
    for (const [target, path] of Object.entries(mapping)) {
      if (!target || FORBIDDEN_KEYS.has(target)) throw new BadRequestException(`Unsafe mapping target: ${target}`);
      const value = this.readPath(payload, path);
      if (value === undefined) throw new BadRequestException(`Missing payload field: ${path}`);
      if (typeof value === 'string' && value.length > MAX_FIELD_LENGTH) throw new BadRequestException(`Payload field too large: ${path}`);
      output[target] = value;
    }
    return output;
  }

  datadog(payload: Record<string, unknown>): Record<string, unknown> {
    return this.map(payload, {
      title: 'title',
      body: 'body',
      service: 'tags.service',
      environment: 'tags.env',
      priority: 'priority',
      link: 'link',
    });
  }

  private readPath(value: unknown, path: string): unknown {
    if (!path || path.split('.').some((part) => FORBIDDEN_KEYS.has(part))) throw new BadRequestException(`Unsafe payload path: ${path}`);
    return path.split('.').reduce<unknown>((current, part) => {
      if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
      return Object.hasOwn(current, part) ? (current as Record<string, unknown>)[part] : undefined;
    }, value);
  }
}
