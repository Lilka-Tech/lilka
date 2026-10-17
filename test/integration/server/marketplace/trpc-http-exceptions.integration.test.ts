import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { ForbiddenException, Module, UnauthorizedException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Query, Router, TRPCModule } from 'nestjs-trpc';
import { z } from 'zod';
import { ApiHttpExceptionMiddleware } from '@/server/api/shared/api-http-exception.middleware';
import { formatPublicApiTrpcError } from '@/server/api/shared/public-trpc-error.formatter';
import { LinkVerificationService } from '@/server/lilka/secrets/domain/services/link-verification.service';
import { RemotePlatformTransport } from '@/server/lilka/secrets/domain/services/remote-platform-transport.service';

@Router()
class ExceptionFixtureRouter {
  @Query({ output: z.unknown() }) forbidden() {
    throw new ForbiddenException('PRIVATE_SECRET_MUST_NEVER_BE_PUBLIC');
  }
  @Query({ output: z.unknown() }) unauthorized() {
    throw new UnauthorizedException('PRIVATE_TOKEN_MUST_NEVER_BE_PUBLIC');
  }
  @Query({ output: z.unknown() }) unknown() {
    throw new Error('PRIVATE_PROVIDER_VALUE_MUST_NEVER_BE_PUBLIC');
  }
}
@Module({
  imports: [TRPCModule.forRoot({ globalMiddlewares: [ApiHttpExceptionMiddleware], errorFormatter: formatPublicApiTrpcError })],
  providers: [ApiHttpExceptionMiddleware, ExceptionFixtureRouter],
})
class FixtureModule {}

it('serializes real Nest procedure denials as HTTP403/401 instead of retryable500, without stacks or private exception bodies', async () => {
  const app = await NestFactory.create<NestFastifyApplication>(FixtureModule, new FastifyAdapter(), { logger: false });
  try {
    await app.listen(0, '127.0.0.1');
    for (const [procedure, status, code] of [
      ['forbidden', 403, 'FORBIDDEN'],
      ['unauthorized', 401, 'UNAUTHORIZED'],
      ['unknown', 500, 'INTERNAL_SERVER_ERROR'],
    ] as const) {
      const response = await fetch(`${await app.getUrl()}/trpc/exceptionFixtureRouter.${procedure}`);
      const body = (await response.json()) as any;
      expect(response.status).toBe(status);
      expect(body.error.data.httpStatus).toBe(status);
      expect(body.error.data.code).toBe(code);
      expect(body.error.data.stack).toBeUndefined();
      expect(JSON.stringify(body)).not.toContain('PRIVATE_');
    }
    const origin = process.env.LILKA_PLATFORM_API_URL;
    process.env.LILKA_PLATFORM_API_URL = await app.getUrl();
    try {
      const transport = new RemotePlatformTransport({ assertCurrent: async () => {} } as any);
      const read = mock(async () => 'CACHE_MUST_NOT_RETURN');
      const evict = mock(async () => {});
      const cloud = {
        captureRuntimeAccess: async () => ({ namespace: 'managed:tenant:user:', assertCurrent: async () => {} }),
        verifyLink: async () => ({ allowed: true, entitled: false, readAllowed: true }),
        downloadSecret: async () =>
          transport.request({ accessToken: 'fixture', tenantId: 'tenant' } as any, { method: 'GET', path: '/trpc/exceptionFixtureRouter.forbidden' }),
      };
      const links = new LinkVerificationService(cloud as any, { read, evict } as any);
      await expect(links.downloadAndCache('project', 'secret')).rejects.toMatchObject({ status: 403 });
      expect(read).not.toHaveBeenCalled();
      expect(evict).toHaveBeenCalledWith('managed:tenant:user:project', 'secret');
    } finally {
      if (origin === undefined) delete process.env.LILKA_PLATFORM_API_URL;
      else process.env.LILKA_PLATFORM_API_URL = origin;
    }
  } finally {
    await app.close();
  }
});
