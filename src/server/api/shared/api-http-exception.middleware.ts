import { HttpException, Injectable } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import type { MiddlewareOptions, MiddlewareResponse, TRPCMiddleware } from 'nestjs-trpc';

const STATUS_ERRORS = {
  400: ['BAD_REQUEST', 'Request validation failed'],
  401: ['UNAUTHORIZED', 'Authentication required'],
  403: ['FORBIDDEN', 'Access denied'],
  404: ['NOT_FOUND', 'Resource not found'],
  405: ['METHOD_NOT_SUPPORTED', 'Method not supported'],
  408: ['TIMEOUT', 'Request timed out'],
  409: ['CONFLICT', 'Resource conflict'],
  413: ['PAYLOAD_TOO_LARGE', 'Request payload too large'],
  422: ['UNPROCESSABLE_CONTENT', 'Request validation failed'],
  429: ['TOO_MANY_REQUESTS', 'Rate limited'],
  500: ['INTERNAL_SERVER_ERROR', 'Internal server error'],
  502: ['BAD_GATEWAY', 'Remote dependency unavailable'],
  503: ['SERVICE_UNAVAILABLE', 'Service unavailable'],
  504: ['GATEWAY_TIMEOUT', 'Request timed out'],
} as const;

/** Nest exceptions are wrapped as INTERNAL_SERVER_ERROR by tRPC's next().
 * Map the cause before HTTP serialization, so authorization denial can never
 * masquerade as a retryable 500 in managed-secret cache fallback. */
export function mapApiHttpException(error: unknown): unknown {
  // tRPC's CJS/ESM boundary may use a different TRPCError constructor.
  // Follow causes rather than depending on instanceof TRPCError.
  let cause = error;
  for (let depth = 0; depth < 4 && !(cause instanceof HttpException); depth++) {
    if (!cause || typeof cause !== 'object' || !('cause' in cause)) return error;
    cause = cause.cause;
  }
  if (!(cause instanceof HttpException)) return error;
  const entry = STATUS_ERRORS[cause.getStatus() as keyof typeof STATUS_ERRORS] ?? STATUS_ERRORS[500];
  // Never forward exception bodies, provider errors, stacks or supplied secret values.
  return new TRPCError({ code: entry[0], message: entry[1] });
}

@Injectable()
export class ApiHttpExceptionMiddleware implements TRPCMiddleware {
  async use(options: MiddlewareOptions): MiddlewareResponse {
    try {
      const result = await options.next();
      return result.ok ? result : { ...result, error: mapApiHttpException(result.error) };
    } catch (error) {
      throw mapApiHttpException(error);
    }
  }
}
