import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ContextOptions, TRPCContext } from 'nestjs-trpc';
import { ApiAccessTokenService } from '@/server/api/auth/domain/services/api-access-token.service';
import { isApiLocalOrTestEnv } from '@/server/api/shared/api-database.config';
import type { ApiRequestContext } from '@/server/api/shared/contracts/api-request-context.contract';

export type MarketplaceContextData = ApiRequestContext;

const DEV_USER = {
  externalIdentity: 'dev|local-dev-user',
  displayName: 'Dev User',
  email: 'dev@localhost',
  avatarUrl: null,
} as const;

const BEARER_PREFIX = 'Bearer ';

@Injectable()
export class MarketplaceTrpcContext implements TRPCContext {
  private readonly devAuthEnabled: boolean;
  private readonly jwtConfigured: boolean;

  constructor(
    @InjectPinoLogger(MarketplaceTrpcContext.name)
    private readonly logger: PinoLogger,
    private readonly accessTokens: ApiAccessTokenService,
  ) {
    this.devAuthEnabled = process.env.API_DEV_AUTH === 'true';
    this.jwtConfigured = Boolean(process.env.API_JWT_SECRET);
    const nodeEnv = process.env.NODE_ENV;
    const isLocalOrTest = isApiLocalOrTestEnv(nodeEnv);

    if (this.devAuthEnabled && !isLocalOrTest) {
      const msg = 'API_DEV_AUTH is only allowed for local development and tests.';
      this.logger.error(msg);
      throw new Error(msg);
    }

    if (!this.jwtConfigured && !isLocalOrTest) {
      const msg = 'API_JWT_SECRET is required outside local development and tests.';
      this.logger.error(msg);
      throw new Error(msg);
    }

    if (!this.jwtConfigured && this.devAuthEnabled) {
      this.logger.info('API_DEV_AUTH enabled with DEV_USER fallback.');
    } else if (!this.jwtConfigured) {
      this.logger.info('API_JWT_SECRET not set - marketplace requests are anonymous in local development.');
    }
  }

  async create(opts: ContextOptions): Promise<Record<string, unknown>> {
    const req = opts.req as FastifyRequest;
    const authHeader = this.resolveAuthorization(req);
    const tenantId = this.readTenantId(req);

    let externalIdentity: string | null = null;
    let displayName = 'Anonymous';
    let email = '';
    let avatarUrl: string | null = null;

    if (authHeader?.startsWith(BEARER_PREFIX)) {
      const token = authHeader.slice(BEARER_PREFIX.length);
      if (!this.jwtConfigured) {
        this.logger.warn('Ignoring bearer token because API JWT auth is not configured.');
      } else {
        try {
          const claims = await this.accessTokens.verifyAccessToken(token);
          externalIdentity = claims.sub;
          displayName = claims.name;
          email = claims.email;
          avatarUrl = claims.picture ?? null;
        } catch (err) {
          if (err instanceof UnauthorizedException) {
            this.logger.warn(`Bearer token rejected: ${err.message}`);
          } else {
            this.logger.warn(`Bearer token rejected: ${(err as Error).message}`);
          }
        }
      }
    }

    if (!this.jwtConfigured && !externalIdentity && this.devAuthEnabled) {
      externalIdentity = DEV_USER.externalIdentity;
      displayName = DEV_USER.displayName;
      email = DEV_USER.email;
      avatarUrl = DEV_USER.avatarUrl;
    }

    if (!externalIdentity) {
      return { userId: null, externalIdentity: null, displayName, email, avatarUrl, tenantId };
    }

    return {
      userId: null,
      externalIdentity,
      displayName,
      email,
      avatarUrl,
      tenantId,
    };
  }

  private resolveAuthorization(req: FastifyRequest): string | undefined {
    if (typeof req.headers.authorization === 'string' && req.headers.authorization.length > 0) {
      return req.headers.authorization;
    }
    const query = req.query as Record<string, unknown> | undefined;
    const raw = query?.authorization;
    if (typeof raw !== 'string' || !raw.trim()) return undefined;
    return raw.startsWith(BEARER_PREFIX) ? raw : `${BEARER_PREFIX}${raw}`;
  }

  private readTenantId(req: FastifyRequest): string | null {
    const header = req.headers['x-lilka-tenant-id'];
    if (typeof header === 'string' && header.length > 0) return header;
    const query = req.query as Record<string, unknown> | undefined;
    const fromQuery = query?.['x-lilka-tenant-id'] ?? query?.tenantId;
    return typeof fromQuery === 'string' && fromQuery.length > 0 ? fromQuery : null;
  }
}
