import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { createRemoteJWKSet, type JWTPayload, jwtVerify } from 'jose';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ContextOptions, TRPCContext } from 'nestjs-trpc';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';

export interface MarketplaceContextData {
  userId: string | null;
  externalIdentity: string | null;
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
  externalIdentity: 'dev|local-dev-user',
  displayName: 'Dev User',
  email: 'dev@localhost',
  avatarUrl: null,
} as const;

const BEARER_PREFIX = 'Bearer ';
const TEST_ENV = 'test';

@Injectable()
export class MarketplaceTrpcContext implements TRPCContext {
  private readonly auth0Domain: string | undefined;
  private readonly auth0Audience: string | undefined;
  private readonly jwks: ReturnType<typeof createRemoteJWKSet> | null;
  private readonly devAuthEnabled: boolean;

  constructor(
    @InjectPinoLogger(MarketplaceTrpcContext.name)
    private readonly logger: PinoLogger,
  ) {
    this.auth0Domain = process.env.AUTH0_DOMAIN;
    this.auth0Audience = process.env.AUTH0_AUDIENCE;
    this.devAuthEnabled = process.env.API_DEV_AUTH === 'true';
    const nodeEnv = process.env.NODE_ENV;
    const isLocalOrTest = !nodeEnv || nodeEnv === AppEnv.DEV || nodeEnv === TEST_ENV;

    if (this.devAuthEnabled && !isLocalOrTest) {
      const msg = 'API_DEV_AUTH is only allowed for local development and tests.';
      this.logger.error(msg);
      throw new Error(msg);
    }

    if (this.auth0Domain) {
      if (!this.auth0Audience) {
        const msg = 'AUTH0_AUDIENCE is required when AUTH0_DOMAIN is configured.';
        this.logger.error(msg);
        throw new Error(msg);
      }
      this.jwks = createRemoteJWKSet(new URL(`https://${this.auth0Domain}/.well-known/jwks.json`));
    } else {
      this.jwks = null;

      if (!isLocalOrTest) {
        const msg = 'AUTH0_DOMAIN is required outside local development and tests.';
        this.logger.error(msg);
        throw new Error(msg);
      }

      if (this.devAuthEnabled) {
        this.logger.warn('AUTH0_DOMAIN not set - API_DEV_AUTH enabled with DEV_USER fallback.');
      } else {
        this.logger.warn('AUTH0_DOMAIN not set - unauthenticated requests will not receive a marketplace user.');
      }
    }
  }

  async create(opts: ContextOptions): Promise<Record<string, unknown>> {
    const req = opts.req as FastifyRequest;
    const authHeader = req.headers.authorization;

    let externalIdentity: string | null = null;
    let displayName = 'Anonymous';
    let email = '';
    let avatarUrl: string | null = null;

    if (authHeader?.startsWith(BEARER_PREFIX)) {
      const token = authHeader.slice(BEARER_PREFIX.length);
      if (!this.jwks || !this.auth0Domain) {
        this.logger.warn('Ignoring bearer token because Auth0 is not configured on the marketplace API.');
      } else {
        const payload = await this.verifyToken(token);
        externalIdentity = payload.sub ?? null;
        if (!externalIdentity) {
          throw new UnauthorizedException('Invalid bearer token');
        }
        displayName = payload.name ?? payload.nickname ?? 'User';
        email = payload.email ?? '';
        avatarUrl = payload.picture ?? null;
      }
    }

    if (!this.auth0Domain && !externalIdentity && this.devAuthEnabled) {
      externalIdentity = DEV_USER.externalIdentity;
      displayName = DEV_USER.displayName;
      email = DEV_USER.email;
      avatarUrl = DEV_USER.avatarUrl;
    }

    if (!externalIdentity) {
      return { userId: null, externalIdentity: null, displayName, email, avatarUrl };
    }

    return {
      userId: null,
      externalIdentity,
      displayName,
      email,
      avatarUrl,
    };
  }

  private async verifyToken(token: string): Promise<Auth0UserPayload> {
    if (!this.jwks) {
      throw new UnauthorizedException('Auth0 JWKS not configured');
    }
    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: `https://${this.auth0Domain}/`,
        audience: this.auth0Audience,
      });
      return payload as Auth0UserPayload;
    } catch (err) {
      this.logger.warn(`JWT verification failed: ${(err as Error).message}`);
      throw new UnauthorizedException('Invalid bearer token');
    }
  }
}
