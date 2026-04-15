import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { FastifyRequest } from 'fastify';
import { createRemoteJWKSet, type JWTPayload, jwtVerify } from 'jose';
import type { ContextOptions, TRPCContext } from 'nestjs-trpc';
import { QueryFailedError, Repository } from 'typeorm';
import { MarketplaceUserEntity } from '../../domain/entities/marketplace-user.entity';
import { PinoLogger } from 'nestjs-pino';

export interface MarketplaceContextData {
  sellerId: string | null;
  auth0Id: string | null;
  displayName: string;
  email: string;
  avatarUrl: string | null;
}

interface Auth0UserPayload extends JWTPayload {
  name?: string;
  nickname?: string;
  email?: string;
  picture?: string;
}

const DEV_USER = {
  auth0Id: 'dev|local-dev-user',
  displayName: 'Dev User',
  email: 'dev@localhost',
  avatarUrl: null,
} as const;

const BEARER_PREFIX = 'Bearer ';

@Injectable()
export class MarketplaceTrpcContext implements TRPCContext {
  private readonly auth0Domain: string | undefined;
  private readonly jwks: ReturnType<typeof createRemoteJWKSet> | null;
  private readonly isProduction: boolean;

  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(MarketplaceUserEntity)
    private readonly userRepository: Repository<MarketplaceUserEntity>,
  ) {
    this.logger.setContext(MarketplaceTrpcContext.name);
    this.auth0Domain = process.env.AUTH0_DOMAIN;
    this.isProduction = process.env.NODE_ENV === 'production';

    if (this.auth0Domain) {
      this.jwks = createRemoteJWKSet(new URL(`https://${this.auth0Domain}/.well-known/jwks.json`));
    } else {
      this.jwks = null;
      if (this.isProduction) {
        // Fail-loud on startup: the server is misconfigured for prod.
        const msg =
          'AUTH0_DOMAIN is required in production but was not set — all requests will be rejected.';
        this.logger.error(msg);
        throw new Error(msg);
      }
      this.logger.warn(
        'AUTH0_DOMAIN not set — running in dev mode with an anonymous DEV_USER fallback.',
      );
    }
  }

  async create(opts: ContextOptions): Promise<Record<string, unknown>> {
    const req = opts.req as FastifyRequest;
    const authHeader = req.headers.authorization;

    let auth0Id: string | null = null;
    let displayName = 'Anonymous';
    let email = '';
    let avatarUrl: string | null = null;

    if (authHeader?.startsWith(BEARER_PREFIX)) {
      const token = authHeader.slice(BEARER_PREFIX.length);
      const payload = await this.verifyToken(token);
      if (payload) {
        auth0Id = payload.sub ?? null;
        displayName = payload.name ?? payload.nickname ?? 'User';
        email = payload.email ?? '';
        avatarUrl = payload.picture ?? null;
      }
    }

    // Dev fallback: when Auth0 is not configured and no valid token was presented.
    if (!this.auth0Domain && !auth0Id && !this.isProduction) {
      auth0Id = DEV_USER.auth0Id;
      displayName = DEV_USER.displayName;
      email = DEV_USER.email;
      avatarUrl = DEV_USER.avatarUrl;
    }

    if (!auth0Id) {
      return { sellerId: null, auth0Id: null, displayName, email, avatarUrl };
    }

    const user = await this.getOrCreateUser(auth0Id, displayName, email, avatarUrl);

    return {
      sellerId: user.id,
      auth0Id,
      displayName: user.displayName,
      email: user.email,
      avatarUrl: user.avatarUrl,
    };
  }

  private async verifyToken(token: string): Promise<Auth0UserPayload | null> {
    if (!this.jwks || !this.auth0Domain) {
      // Dev mode without Auth0 — tokens are not trusted and are ignored.
      return null;
    }
    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: `https://${this.auth0Domain}/`,
      });
      return payload as Auth0UserPayload;
    } catch (err) {
      this.logger.warn(`JWT verification failed: ${(err as Error).message}`);
      return null;
    }
  }

  private async getOrCreateUser(
    auth0Id: string,
    displayName: string,
    email: string,
    avatarUrl: string | null,
  ): Promise<MarketplaceUserEntity> {
    const existing = await this.userRepository.findOne({ where: { auth0Id } });
    if (existing) return existing;

    try {
      const user = this.userRepository.create({
        auth0Id,
        displayName,
        email,
        avatarUrl,
        bio: null,
      });
      return await this.userRepository.save(user);
    } catch (err) {
      // Race condition: another request created the user between our find and save.
      // The unique constraint on auth0Id will reject the duplicate — re-fetch.
      if (err instanceof QueryFailedError) {
        const retry = await this.userRepository.findOne({ where: { auth0Id } });
        if (retry) return retry;
      }
      throw err;
    }
  }
}
