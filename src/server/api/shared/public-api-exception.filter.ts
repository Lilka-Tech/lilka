import { randomUUID } from 'node:crypto';
import { ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

@Catch()
export class PublicApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const correlationId = typeof request.headers['x-correlation-id'] === 'string' ? request.headers['x-correlation-id'] : randomUUID();
    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const response = exception instanceof HttpException ? exception.getResponse() : null;
    const rawMessage =
      typeof response === 'string'
        ? response
        : typeof response === 'object' && response && 'message' in response
          ? (response as { message: unknown }).message
          : null;
    const message = Array.isArray(rawMessage)
      ? rawMessage.join('; ')
      : typeof rawMessage === 'string'
        ? rawMessage
        : status === 500
          ? 'Internal server error'
          : 'Request failed';
    const code = this.code(status, message);
    reply.header('x-correlation-id', correlationId).status(status).send({ error: { code, message, correlationId } });
  }
  private code(status: number, message: string) {
    if (status === 401) return 'authentication_required';
    if (status === 403)
      return /quota|budget|limit/i.test(message) ? 'quota_exceeded' : /plan|entitlement|package/i.test(message) ? 'entitlement_required' : 'scope_missing';
    if (status === 400 || status === 422) return 'validation_failed';
    if (status === 404) return 'not_found';
    if (status === 409) return 'conflict';
    if (status === 429) return 'rate_limited';
    if (status >= 500) return 'internal_error';
    return 'request_failed';
  }
}
