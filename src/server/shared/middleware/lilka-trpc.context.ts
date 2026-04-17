import { Injectable } from '@nestjs/common';
import type { CreateFastifyContextOptions } from '@trpc/server/adapters/fastify';
import type { TRPCContext } from 'nestjs-trpc';

export interface LilkaContext extends Record<string, unknown> {
  token: string;
}

@Injectable()
export class LilkaTrpcContext implements TRPCContext {
  async create(opts: CreateFastifyContextOptions): Promise<LilkaContext> {
    const authHeader = opts.req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : '';
    return { token };
  }
}
