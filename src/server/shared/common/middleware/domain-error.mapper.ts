import { Injectable, NotFoundException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';

@Injectable()
export class DomainErrorMapper {
  async runMapped<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      throw this.toTrpcError(err);
    }
  }

  toTrpcError(err: unknown): unknown {
    if (!(err instanceof Error)) return err;

    if (err instanceof NotFoundException) {
      return new TRPCError({ code: 'NOT_FOUND', message: err.message, cause: err });
    }

    return err;
  }
}
