import { Injectable, Logger } from '@nestjs/common';
import type { TRPCContext, ContextOptions } from 'nestjs-trpc';
import type { FastifyRequest } from 'fastify';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MarketplaceUserEntity } from '../users/domain/entities/marketplace-user.entity';

export interface MarketplaceContextData {
  sellerId: string | null;
  auth0Id: string | null;
  displayName: string;
  email: string;
  avatarUrl: string | null;
}

const DEV_USER = {
  auth0Id: 'dev|local-dev-user',
  displayName: 'Dev User',
  email: 'dev@localhost',
  avatarUrl: null,
};

@Injectable()
export class MarketplaceTrpcContext implements TRPCContext {
  private readonly logger = new Logger(MarketplaceTrpcContext.name);

  constructor(
    @InjectRepository(MarketplaceUserEntity)
    private readonly userRepository: Repository<MarketplaceUserEntity>,
  ) {}

  async create(opts: ContextOptions): Promise<Record<string, unknown>> {
    const req = opts.req as FastifyRequest;
    const authHeader = req.headers.authorization;

    const auth0Domain = process.env.AUTH0_DOMAIN;

    let auth0Id: string | null = null;
    let displayName = 'Anonymous';
    let email = '';
    let avatarUrl: string | null = null;

    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice(7);
      try {
        const payload = this.decodeJwtPayload(token);
        auth0Id = payload.sub ?? null;
        displayName = payload.name ?? payload.nickname ?? 'User';
        email = payload.email ?? '';
        avatarUrl = payload.picture ?? null;
      } catch (err) {
        this.logger.warn('Failed to decode JWT payload');
      }
    }

    // Dev fallback: when Auth0 is not configured and no valid JWT was found (non-production only)
    if (!auth0Domain && !auth0Id && process.env.NODE_ENV !== 'production') {
      auth0Id = DEV_USER.auth0Id;
      displayName = DEV_USER.displayName;
      email = DEV_USER.email;
      avatarUrl = DEV_USER.avatarUrl;
    } else if (!auth0Id) {
      return { sellerId: null, auth0Id: null, displayName, email, avatarUrl };
    }

    // Resolve or create the MarketplaceUser to get the UUID sellerId
    const user = await this.getOrCreateUser(auth0Id, displayName, email, avatarUrl);

    return {
      sellerId: user.id,
      auth0Id,
      displayName: user.displayName,
      email: user.email,
      avatarUrl: user.avatarUrl,
    };
  }

  private async getOrCreateUser(
    auth0Id: string,
    displayName: string,
    email: string,
    avatarUrl: string | null,
  ): Promise<MarketplaceUserEntity> {
    const existing = await this.userRepository.findOne({ where: { auth0Id } });
    if (existing) return existing;
    const user = this.userRepository.create({ auth0Id, displayName, email, avatarUrl, bio: null });
    return this.userRepository.save(user);
  }

  private decodeJwtPayload(token: string): Record<string, any> {
    const parts = token.split('.');
    if (parts.length < 2) throw new Error('Invalid JWT');
    const payload = Buffer.from(parts[1], 'base64url').toString('utf-8');
    return JSON.parse(payload);
  }
}
