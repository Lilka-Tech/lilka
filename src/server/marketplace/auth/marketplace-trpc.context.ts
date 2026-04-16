import { Injectable } from '@nestjs/common';
import type { CreateFastifyContextOptions } from '@trpc/server/adapters/fastify';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { TRPCContext } from 'nestjs-trpc';

export interface MarketplaceContext extends Record<string, unknown> {
  sellerId: string | null;
  auth0Id: string | null;
  email: string | null;
  name: string | null;
  picture: string | null;
}

@Injectable()
export class MarketplaceTrpcContext implements TRPCContext {
  private readonly jwks: ReturnType<typeof createRemoteJWKSet> | null;
  private readonly auth0Domain: string | undefined;

  constructor() {
    this.auth0Domain = process.env.AUTH0_DOMAIN;
    this.jwks = this.auth0Domain
      ? createRemoteJWKSet(new URL(`https://${this.auth0Domain}/.well-known/jwks.json`))
      : null;
  }

  async create(opts: CreateFastifyContextOptions): Promise<MarketplaceContext> {
    const authHeader = opts.req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ') || !this.jwks || !this.auth0Domain) {
      return { sellerId: null, auth0Id: null, email: null, name: null, picture: null };
    }

    const token = authHeader.slice(7);
    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: `https://${this.auth0Domain}`,
      });

      return {
        sellerId: (payload.sub as string) ?? null,
        auth0Id: (payload.sub as string) ?? null,
        email: (payload.email as string) ?? null,
        name: (payload.name as string) ?? (payload.nickname as string) ?? null,
        picture: (payload.picture as string) ?? null,
      };
    } catch {
      return { sellerId: null, auth0Id: null, email: null, name: null, picture: null };
    }
  }
}
