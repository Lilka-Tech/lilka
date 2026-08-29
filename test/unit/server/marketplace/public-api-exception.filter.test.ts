import { describe, expect, it } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import { PublicApiExceptionFilter } from '@server/api/shared/public-api-exception.filter';

describe('PublicApiExceptionFilter', () => {
  it('returns a stable error envelope and propagates correlation id', () => {
    let status = 0;
    let body: any;
    const reply = {
      header: () => reply,
      status: (value: number) => {
        status = value;
        return reply;
      },
      send: (value: any) => {
        body = value;
      },
    };
    const host = { switchToHttp: () => ({ getRequest: () => ({ headers: { 'x-correlation-id': 'corr-1' } }), getResponse: () => reply }) };
    new PublicApiExceptionFilter().catch(new ForbiddenException('Cloud plan entitlement required'), host as any);
    expect(status).toBe(403);
    expect(body).toEqual({ error: { code: 'entitlement_required', message: 'Cloud plan entitlement required', correlationId: 'corr-1' } });
  });
});
