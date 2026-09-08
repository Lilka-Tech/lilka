import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';

/** Preserve expected domain failures at tRPC boundaries; unexpected errors remain failures. */
export function throwDomainError(error: unknown): never {
  const code =
    error instanceof BadRequestException
      ? 'BAD_REQUEST'
      : error instanceof ForbiddenException
        ? 'FORBIDDEN'
        : error instanceof NotFoundException
          ? 'NOT_FOUND'
          : error instanceof ConflictException
            ? 'CONFLICT'
            : null;
  if (code) throw new TRPCError({ code, message: (error as Error).message, cause: error });
  throw error;
}
