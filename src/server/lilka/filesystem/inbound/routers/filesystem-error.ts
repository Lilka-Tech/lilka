import { HttpException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';

type TrpcErrorCode = ConstructorParameters<typeof TRPCError>[0]['code'];

const HTTP_STATUS_TO_TRPC_CODE: Record<number, TrpcErrorCode> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'TOO_MANY_REQUESTS',
};

function nodeErrnoToTrpcCode(code: string): TrpcErrorCode {
  switch (code) {
    case 'ENOENT':
      return 'NOT_FOUND';
    case 'EACCES':
    case 'EPERM':
      return 'FORBIDDEN';
    case 'EEXIST':
      return 'CONFLICT';
    case 'EISDIR':
    case 'ENOTDIR':
      return 'BAD_REQUEST';
    default:
      return 'INTERNAL_SERVER_ERROR';
  }
}

// nestjs-trpc invokes procedures without try/catch, so NestJS HttpExceptions and
// Node errno errors leaking from the filesystem adapter become INTERNAL_SERVER_ERROR (500).
// Translating them at the router boundary keeps client-facing 4xx semantics intact.
export function toFilesystemTrpcError(error: unknown): TRPCError {
  if (error instanceof TRPCError) {
    return error;
  }

  if (error instanceof HttpException) {
    return new TRPCError({
      code: HTTP_STATUS_TO_TRPC_CODE[error.getStatus()] ?? 'INTERNAL_SERVER_ERROR',
      message: error.message,
      cause: error,
    });
  }

  if (isErrnoException(error)) {
    return new TRPCError({
      code: nodeErrnoToTrpcCode(error.code),
      message: error.message,
      cause: error,
    });
  }

  return new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: String(error), cause: error });
}

function isErrnoException(error: unknown): error is NodeJS.ErrnoException & { code: string } {
  return error instanceof Error && typeof (error as NodeJS.ErrnoException).code === 'string';
}
