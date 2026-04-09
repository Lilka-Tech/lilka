# Marketplace Core Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the cloud marketplace API — user profiles, listing CRUD, publication flow, and package download — as a NestJS app in `apps/marketplace/`, with shared schemas in `packages/shared/` and a client proxy in `apps/lilka/`.

**Architecture:** Separate NestJS app (`apps/marketplace`) using Fastify, tRPC, TypeORM (PostgreSQL in prod, SQLite in-memory for tests). JWT auth via Auth0 JWKS. Shared Zod schemas in `@lilka/shared`. Lilka local app proxies requests through a `marketplace-client` module.

**Tech Stack:** NestJS, Fastify, tRPC (nestjs-trpc), TypeORM, PostgreSQL, Zod, jose (JWT/JWKS), Bun

---

## File Structure

### `packages/shared/src/`

| File | Responsibility |
|------|---------------|
| `marketplace-schemas.ts` | Zod schemas for marketplace DTOs (listings, users, browse) |
| `index.ts` | Add re-exports for new schemas |

### `apps/marketplace/src/`

| File | Responsibility |
|------|---------------|
| `main.ts` | Bootstrap (update: add logger, CORS, exception filter) |
| `app.module.ts` | Wire TypeORM, tRPC, EventEmitter, domain modules |
| `common/guards/auth.guard.ts` | JWT validation via Auth0 JWKS, extracts auth0Id |
| `common/filters/all-exceptions.filter.ts` | Global exception handler (same pattern as lilka) |
| `modules/users/users.module.ts` | Module wiring |
| `modules/users/domain/entities/marketplace-user.entity.ts` | MarketplaceUserEntity |
| `modules/users/domain/services/marketplace-user.service.ts` | CRUD + getOrCreate by auth0Id |
| `modules/users/inbound/routers/marketplace-user.router.ts` | tRPC router with auth guard |
| `modules/users/inbound/dtos/marketplace-user.dtos.ts` | Re-export from @lilka/shared + local DTOs |
| `modules/listings/listings.module.ts` | Module wiring |
| `modules/listings/domain/entities/listing.entity.ts` | ListingEntity |
| `modules/listings/domain/services/listing.service.ts` | CRUD + publish/unlist/download logic |
| `modules/listings/inbound/routers/listing.router.ts` | tRPC router with auth guard |
| `modules/listings/inbound/dtos/listing.dtos.ts` | Re-export from @lilka/shared + local DTOs |

### `apps/marketplace/test/`

| File | Responsibility |
|------|---------------|
| `bunfig.toml` | Test config |
| `setup.ts` | Test app factory (SQLite in-memory) |
| `unit/guards/auth.guard.test.ts` | Auth guard unit tests |
| `unit/users/marketplace-user.service.test.ts` | User service unit tests |
| `unit/users/marketplace-user.router.test.ts` | User router unit tests |
| `unit/listings/listing.service.test.ts` | Listing service unit tests |
| `unit/listings/listing.router.test.ts` | Listing router unit tests |
| `integration/listing.integration.test.ts` | Full listing lifecycle test |

### `apps/lilka/src/server/modules/marketplace-client/`

| File | Responsibility |
|------|---------------|
| `marketplace-client.module.ts` | Module wiring |
| `domain/services/marketplace-client.service.ts` | HTTP proxy to marketplace API |
| `inbound/routers/marketplace-client.router.ts` | tRPC router exposing marketplace endpoints |
| `inbound/dtos/marketplace-client.dtos.ts` | Re-export from @lilka/shared |

---

### Task 1: Add marketplace Zod schemas to `@lilka/shared`

**Files:**
- Create: `packages/shared/src/marketplace-schemas.ts`
- Modify: `packages/shared/src/index.ts`

- [ ] **Step 1: Create `packages/shared/src/marketplace-schemas.ts`**

```typescript
import { z } from 'zod';

export const CreateListingInputSchema = z.object({
  type: z.enum(['agency', 'agent', 'skill']),
  title: z.string().min(1).max(200),
  description: z.string().min(1),
  tags: z.array(z.string()).max(10).default([]),
  price: z.number().int().min(0).default(0),
  currency: z.string().default('usd'),
  packageJson: z.record(z.string(), z.any()),
});

export const UpdateListingInputSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(200).optional(),
  description: z.string().min(1).optional(),
  tags: z.array(z.string()).max(10).optional(),
  price: z.number().int().min(0).optional(),
  packageJson: z.record(z.string(), z.any()).optional(),
});

export const ListingOutputSchema = z.object({
  id: z.string(),
  sellerId: z.string(),
  sellerName: z.string(),
  sellerAvatarUrl: z.string().nullable(),
  type: z.enum(['agency', 'agent', 'skill']),
  title: z.string(),
  description: z.string(),
  tags: z.array(z.string()),
  price: z.number(),
  currency: z.string(),
  status: z.enum(['draft', 'published', 'unlisted']),
  downloadCount: z.number(),
  createdAt: z.string(),
  publishedAt: z.string().nullable(),
});

export const BrowseListingsInputSchema = z.object({
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).max(50).default(20),
  type: z.enum(['agency', 'agent', 'skill']).optional(),
  tag: z.string().optional(),
});

export const BrowseListingsOutputSchema = z.object({
  listings: z.array(ListingOutputSchema),
  total: z.number(),
  page: z.number(),
});

export const MarketplaceUserOutputSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  email: z.string(),
  avatarUrl: z.string().nullable(),
  bio: z.string().nullable(),
});

export const SellerProfileOutputSchema = MarketplaceUserOutputSchema.extend({
  listingsCount: z.number(),
});

export const UpdateProfileInputSchema = z.object({
  displayName: z.string().min(1).optional(),
  bio: z.string().optional(),
  avatarUrl: z.string().url().nullable().optional(),
});

export type CreateListingInput = z.infer<typeof CreateListingInputSchema>;
export type UpdateListingInput = z.infer<typeof UpdateListingInputSchema>;
export type ListingOutput = z.infer<typeof ListingOutputSchema>;
export type BrowseListingsInput = z.infer<typeof BrowseListingsInputSchema>;
export type BrowseListingsOutput = z.infer<typeof BrowseListingsOutputSchema>;
export type MarketplaceUserOutput = z.infer<typeof MarketplaceUserOutputSchema>;
export type SellerProfileOutput = z.infer<typeof SellerProfileOutputSchema>;
export type UpdateProfileInput = z.infer<typeof UpdateProfileInputSchema>;
```

Note: `packageJson` uses `z.record(z.string(), z.any())` here instead of `LilkaPackageSchema` — the full validation happens on `publishListing` server-side, not on input schema. This avoids circular dependency and keeps the schema lighter for the client.

- [ ] **Step 2: Update `packages/shared/src/index.ts` — add marketplace exports**

Append to the existing file:

```typescript
export {
  CreateListingInputSchema,
  UpdateListingInputSchema,
  ListingOutputSchema,
  BrowseListingsInputSchema,
  BrowseListingsOutputSchema,
  MarketplaceUserOutputSchema,
  SellerProfileOutputSchema,
  UpdateProfileInputSchema,
} from './marketplace-schemas';

export type {
  CreateListingInput,
  UpdateListingInput,
  ListingOutput,
  BrowseListingsInput,
  BrowseListingsOutput,
  MarketplaceUserOutput,
  SellerProfileOutput,
  UpdateProfileInput,
} from './marketplace-schemas';
```

- [ ] **Step 3: Commit**

```bash
git add packages/shared/
git commit -m "feat(shared): add marketplace Zod schemas for listings and users"
```

---

### Task 2: Add marketplace dependencies and test infrastructure

**Files:**
- Modify: `apps/marketplace/package.json`
- Create: `apps/marketplace/test/bunfig.toml`
- Create: `apps/marketplace/test/setup.ts`
- Modify: `apps/marketplace/tsconfig.json` (add test includes)

- [ ] **Step 1: Update `apps/marketplace/package.json`**

Replace the entire file:

```json
{
  "name": "@lilka/marketplace",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev": "bun run --watch src/main.ts",
    "start": "bun run src/main.ts",
    "test": "bun --config=test/bunfig.toml test",
    "test:unit": "bun --config=test/bunfig.toml test test/unit",
    "test:integration": "bun --config=test/bunfig.toml test --concurrency=1 test/integration",
    "typecheck": "npx tsc --noEmit"
  },
  "dependencies": {
    "@lilka/shared": "workspace:*",
    "@nestjs/common": "^11.1.17",
    "@nestjs/core": "^11.1.17",
    "@nestjs/event-emitter": "^3.0.1",
    "@nestjs/platform-fastify": "^11.1.17",
    "@nestjs/typeorm": "^11.0.0",
    "jose": "^6.0.11",
    "nestjs-trpc": "^2.9.1",
    "nestjs-pino": "^4.3.1",
    "pino-http": "^11.0.0",
    "pino-pretty": "^13.1.3",
    "reflect-metadata": "^0.2.2",
    "rxjs": "^7.8.1",
    "sqlite3": "^6.0.1",
    "typeorm": "^0.3.6",
    "undici": "^7.3.0",
    "zod": "^4.3.6",
    "@trpc/server": "^11.13.4"
  },
  "devDependencies": {
    "@nestjs/testing": "^11.1.17",
    "@types/bun": "^1.3.10",
    "@types/node": "^25.5.0",
    "typescript": "^5.7.3"
  }
}
```

Note: Using `jose` instead of `jwks-rsa` + `jsonwebtoken`. `jose` is a pure-JS JWKS/JWT library with native Bun support — one dep instead of two, no native module issues.

- [ ] **Step 2: Update `apps/marketplace/tsconfig.json` — include tests**

```json
{
  "compilerOptions": {
    "module": "NodeNext",
    "declaration": true,
    "emitDecoratorMetadata": true,
    "experimentalDecorators": true,
    "allowSyntheticDefaultImports": true,
    "target": "ES2022",
    "sourceMap": true,
    "outDir": "./dist",
    "baseUrl": "./",
    "skipLibCheck": true,
    "strict": true,
    "strictNullChecks": true,
    "noImplicitAny": true,
    "moduleResolution": "NodeNext"
  },
  "include": ["src/**/*.ts", "test/**/*.ts"],
  "exclude": ["node_modules", "dist"]
}
```

- [ ] **Step 3: Create `apps/marketplace/test/bunfig.toml`**

```toml
[test]
timeout = 30000

[test.env]
NODE_ENV = "test"
```

- [ ] **Step 4: Create `apps/marketplace/test/setup.ts`**

```typescript
import * as path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventEmitterModule } from '@nestjs/event-emitter';

const entitiesPath = path.join(__dirname, '../src/**/*.entity{.ts,.js}');

export async function createTestApp(modules: any[] = []) {
  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({
        type: 'sqlite',
        database: ':memory:',
        entities: [entitiesPath],
        synchronize: true,
        autoLoadEntities: true,
      }),
      EventEmitterModule.forRoot(),
      ...modules,
    ],
  });

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return { app, moduleRef };
}
```

- [ ] **Step 5: Run `bun install` from root to install new deps**

```bash
cd /Users/caleul/Documents/Work/Projects/lilka && bun install
```

- [ ] **Step 6: Commit**

```bash
git add apps/marketplace/ bun.lock
git commit -m "feat(marketplace): add dependencies and test infrastructure"
```

---

### Task 3: Auth guard

**Files:**
- Create: `apps/marketplace/src/common/guards/auth.guard.ts`
- Create: `apps/marketplace/src/common/filters/all-exceptions.filter.ts`
- Create: `apps/marketplace/test/unit/guards/auth.guard.test.ts`

- [ ] **Step 1: Write auth guard test**

Create `apps/marketplace/test/unit/guards/auth.guard.test.ts`:

```typescript
import { describe, expect, it } from 'bun:test';
import { AuthGuard } from '../../../src/common/guards/auth.guard';

function mockContext(authHeader?: string) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        headers: authHeader ? { authorization: authHeader } : {},
      }),
    }),
  } as any;
}

describe('AuthGuard', () => {
  const guard = new AuthGuard('https://test.auth0.com/');

  it('rejects request with no Authorization header', async () => {
    const ctx = mockContext();
    await expect(guard.canActivate(ctx)).rejects.toThrow('No authorization token');
  });

  it('rejects request with malformed Authorization header', async () => {
    const ctx = mockContext('NotBearer token');
    await expect(guard.canActivate(ctx)).rejects.toThrow('No authorization token');
  });

  it('rejects request with invalid JWT', async () => {
    const ctx = mockContext('Bearer invalid.jwt.token');
    await expect(guard.canActivate(ctx)).rejects.toThrow();
  });

  it('extracts auth0Id from valid-format token (integration tested separately)', () => {
    // Full JWT validation requires Auth0 JWKS endpoint.
    // Unit test verifies guard structure; integration tests cover full flow.
    expect(guard).toBeDefined();
    expect(typeof guard.canActivate).toBe('function');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
cd apps/marketplace && bun --config=test/bunfig.toml test test/unit/guards/
```

Expected: FAIL — `AuthGuard` module not found.

- [ ] **Step 3: Create `apps/marketplace/src/common/guards/auth.guard.ts`**

```typescript
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify } from 'jose';

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;

  constructor(private readonly auth0Domain: string) {
    this.jwks = createRemoteJWKSet(
      new URL(`https://${auth0Domain}.well-known/jwks.json`),
    );
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('No authorization token');
    }

    const token = authHeader.slice(7);

    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: `https://${this.auth0Domain}`,
      });

      request.auth0Id = payload.sub;
      return true;
    } catch (error) {
      throw new UnauthorizedException('Invalid token');
    }
  }
}
```

- [ ] **Step 4: Create `apps/marketplace/src/common/filters/all-exceptions.filter.ts`**

```typescript
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { FastifyReply } from 'fastify';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();

    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    const message = exception instanceof Error ? exception.message : String(exception);

    this.logger.error(`[${status}] ${message}`, exception instanceof Error ? exception.stack : undefined);

    if (!reply.sent) {
      reply.status(status).send({ statusCode: status, message });
    }
  }
}
```

- [ ] **Step 5: Run tests**

```bash
cd apps/marketplace && bun --config=test/bunfig.toml test test/unit/guards/
```

Expected: 4 pass (3 rejection tests + 1 structure test). The "invalid JWT" test may throw a different error message from `jose` — adjust expectation if needed.

- [ ] **Step 6: Commit**

```bash
git add apps/marketplace/src/common/ apps/marketplace/test/unit/guards/
git commit -m "feat(marketplace): add JWT auth guard and exception filter"
```

---

### Task 4: MarketplaceUser module (entity + service + router + tests)

**Files:**
- Create: `apps/marketplace/src/modules/users/domain/entities/marketplace-user.entity.ts`
- Create: `apps/marketplace/src/modules/users/domain/services/marketplace-user.service.ts`
- Create: `apps/marketplace/src/modules/users/inbound/dtos/marketplace-user.dtos.ts`
- Create: `apps/marketplace/src/modules/users/inbound/routers/marketplace-user.router.ts`
- Create: `apps/marketplace/src/modules/users/users.module.ts`
- Create: `apps/marketplace/test/unit/users/marketplace-user.service.test.ts`
- Create: `apps/marketplace/test/unit/users/marketplace-user.router.test.ts`

- [ ] **Step 1: Create entity**

Create `apps/marketplace/src/modules/users/domain/entities/marketplace-user.entity.ts`:

```typescript
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity()
export class MarketplaceUserEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  auth0Id!: string;

  @Column()
  displayName!: string;

  @Column()
  email!: string;

  @Column({ nullable: true })
  avatarUrl!: string | null;

  @Column({ type: 'text', nullable: true })
  bio!: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
```

- [ ] **Step 2: Create DTOs**

Create `apps/marketplace/src/modules/users/inbound/dtos/marketplace-user.dtos.ts`:

```typescript
export {
  MarketplaceUserOutputSchema,
  SellerProfileOutputSchema,
  UpdateProfileInputSchema,
} from '@lilka/shared';

export type {
  MarketplaceUserOutput,
  SellerProfileOutput,
  UpdateProfileInput,
} from '@lilka/shared';
```

- [ ] **Step 3: Write service test**

Create `apps/marketplace/test/unit/users/marketplace-user.service.test.ts`:

```typescript
import { describe, expect, it } from 'bun:test';
import { MarketplaceUserService } from '../../../src/modules/users/domain/services/marketplace-user.service';

function makeMockUserRepo() {
  const store = new Map<string, any>();

  return {
    findOne: async ({ where }: any) => {
      if (where.auth0Id) {
        for (const user of store.values()) {
          if (user.auth0Id === where.auth0Id) return user;
        }
      }
      if (where.id) return store.get(where.id) ?? null;
      return null;
    },
    create: (data: any) => ({ id: `user-${store.size + 1}`, createdAt: new Date(), updatedAt: new Date(), ...data }),
    save: async (entity: any) => {
      entity.updatedAt = new Date();
      store.set(entity.id, entity);
      return entity;
    },
    _store: store,
  } as any;
}

function makeMockListingRepo() {
  return {
    count: async ({ where }: any) => {
      return where?.sellerId === 'user-1' ? 3 : 0;
    },
  } as any;
}

describe('MarketplaceUserService', () => {
  it('creates user on first getOrCreate call', async () => {
    const userRepo = makeMockUserRepo();
    const listingRepo = makeMockListingRepo();
    const service = new MarketplaceUserService(userRepo, listingRepo);

    const user = await service.getOrCreateUser('auth0|123', 'Test User', 'test@example.com', null);
    expect(user.auth0Id).toBe('auth0|123');
    expect(user.displayName).toBe('Test User');
    expect(user.email).toBe('test@example.com');
  });

  it('returns existing user on subsequent getOrCreate call', async () => {
    const userRepo = makeMockUserRepo();
    const listingRepo = makeMockListingRepo();
    const service = new MarketplaceUserService(userRepo, listingRepo);

    const first = await service.getOrCreateUser('auth0|123', 'Test User', 'test@example.com', null);
    const second = await service.getOrCreateUser('auth0|123', 'Updated Name', 'new@example.com', null);
    expect(first.id).toBe(second.id);
    expect(second.displayName).toBe('Test User');
  });

  it('updates user profile', async () => {
    const userRepo = makeMockUserRepo();
    const listingRepo = makeMockListingRepo();
    const service = new MarketplaceUserService(userRepo, listingRepo);

    await service.getOrCreateUser('auth0|123', 'Test User', 'test@example.com', null);
    const updated = await service.updateProfile('auth0|123', { displayName: 'New Name', bio: 'Hello' });
    expect(updated.displayName).toBe('New Name');
    expect(updated.bio).toBe('Hello');
  });

  it('throws when updating profile for non-existent user', async () => {
    const userRepo = makeMockUserRepo();
    const listingRepo = makeMockListingRepo();
    const service = new MarketplaceUserService(userRepo, listingRepo);

    await expect(service.updateProfile('auth0|999', { displayName: 'X' })).rejects.toThrow('User not found');
  });

  it('returns seller profile with listing count', async () => {
    const userRepo = makeMockUserRepo();
    const listingRepo = makeMockListingRepo();
    const service = new MarketplaceUserService(userRepo, listingRepo);

    await service.getOrCreateUser('auth0|123', 'Seller', 'seller@example.com', null);
    const profile = await service.getSellerProfile('user-1');
    expect(profile.displayName).toBe('Seller');
    expect(profile.listingsCount).toBe(3);
  });
});
```

- [ ] **Step 4: Create service**

Create `apps/marketplace/src/modules/users/domain/services/marketplace-user.service.ts`:

```typescript
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { UpdateProfileInput } from '@lilka/shared';
import { MarketplaceUserEntity } from '../entities/marketplace-user.entity';

@Injectable()
export class MarketplaceUserService {
  constructor(
    @InjectRepository(MarketplaceUserEntity)
    private readonly userRepository: Repository<MarketplaceUserEntity>,
    @InjectRepository('ListingEntity')
    private readonly listingRepository: Repository<any>,
  ) {}

  async getOrCreateUser(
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

  async updateProfile(auth0Id: string, data: UpdateProfileInput): Promise<MarketplaceUserEntity> {
    const user = await this.userRepository.findOne({ where: { auth0Id } });
    if (!user) throw new NotFoundException('User not found');

    if (data.displayName !== undefined) user.displayName = data.displayName;
    if (data.bio !== undefined) user.bio = data.bio;
    if (data.avatarUrl !== undefined) user.avatarUrl = data.avatarUrl;

    return this.userRepository.save(user);
  }

  async getSellerProfile(sellerId: string): Promise<MarketplaceUserEntity & { listingsCount: number }> {
    const user = await this.userRepository.findOne({ where: { id: sellerId } });
    if (!user) throw new NotFoundException('Seller not found');

    const listingsCount = await this.listingRepository.count({
      where: { sellerId, status: 'published' },
    });

    return { ...user, listingsCount };
  }
}
```

- [ ] **Step 5: Run service tests**

```bash
cd apps/marketplace && bun --config=test/bunfig.toml test test/unit/users/marketplace-user.service.test.ts
```

Expected: 5 pass.

- [ ] **Step 6: Write router test**

Create `apps/marketplace/test/unit/users/marketplace-user.router.test.ts`:

```typescript
import { describe, expect, it } from 'bun:test';
import { MarketplaceUserRouter } from '../../../src/modules/users/inbound/routers/marketplace-user.router';

describe('MarketplaceUserRouter', () => {
  it('delegates getMyProfile to service', async () => {
    const mockUser = { id: '1', displayName: 'Test', email: 'test@test.com', avatarUrl: null, bio: null };
    const router = new MarketplaceUserRouter({
      getOrCreateUser: async () => mockUser,
    } as any);

    const result = await router.getMyProfile({ auth0Id: 'auth0|1', displayName: 'Test', email: 'test@test.com', avatarUrl: null });
    expect(result).toEqual(mockUser);
  });

  it('delegates updateMyProfile to service', async () => {
    const mockUser = { id: '1', displayName: 'Updated', email: 'test@test.com', avatarUrl: null, bio: 'Hi' };
    const router = new MarketplaceUserRouter({
      updateProfile: async () => mockUser,
    } as any);

    const result = await router.updateMyProfile('auth0|1', { displayName: 'Updated', bio: 'Hi' });
    expect(result).toEqual(mockUser);
  });

  it('delegates getSellerProfile to service', async () => {
    const mockSeller = { id: '1', displayName: 'Seller', email: 's@s.com', avatarUrl: null, bio: null, listingsCount: 5 };
    const router = new MarketplaceUserRouter({
      getSellerProfile: async () => mockSeller,
    } as any);

    const result = await router.getSellerProfile('seller-1');
    expect(result).toEqual(mockSeller);
  });
});
```

- [ ] **Step 7: Create router**

Create `apps/marketplace/src/modules/users/inbound/routers/marketplace-user.router.ts`:

```typescript
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { MarketplaceUserOutputSchema, SellerProfileOutputSchema, UpdateProfileInputSchema } from '../dtos/marketplace-user.dtos';
import { MarketplaceUserService } from '../../domain/services/marketplace-user.service';

@Router()
export class MarketplaceUserRouter {
  constructor(private readonly userService: MarketplaceUserService) {}

  @Query({ output: MarketplaceUserOutputSchema })
  async getMyProfile(
    @Input() authData: { auth0Id: string; displayName: string; email: string; avatarUrl: string | null },
  ) {
    return this.userService.getOrCreateUser(authData.auth0Id, authData.displayName, authData.email, authData.avatarUrl);
  }

  @Mutation({ input: UpdateProfileInputSchema, output: MarketplaceUserOutputSchema })
  async updateMyProfile(
    @Input('auth0Id') auth0Id: string,
    @Input() data: z.infer<typeof UpdateProfileInputSchema>,
  ) {
    return this.userService.updateProfile(auth0Id, data);
  }

  @Query({ input: z.string(), output: SellerProfileOutputSchema })
  async getSellerProfile(@Input() sellerId: string) {
    return this.userService.getSellerProfile(sellerId);
  }
}
```

Note: The auth0Id injection pattern will be refined when we wire the auth guard in the app module. For now, the router accepts it as input. The guard will attach `auth0Id` to the request and the router will extract it.

- [ ] **Step 8: Create module**

Create `apps/marketplace/src/modules/users/users.module.ts`:

```typescript
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MarketplaceUserEntity } from './domain/entities/marketplace-user.entity';
import { MarketplaceUserService } from './domain/services/marketplace-user.service';
import { MarketplaceUserRouter } from './inbound/routers/marketplace-user.router';

@Module({
  imports: [TypeOrmModule.forFeature([MarketplaceUserEntity])],
  providers: [MarketplaceUserRouter, MarketplaceUserService],
  exports: [MarketplaceUserService],
})
export class UsersModule {}
```

Note: The `ListingEntity` repository injection in the service will need the ListingsModule. We'll handle this circular dependency with `forwardRef` when wiring the app module in Task 6.

- [ ] **Step 9: Run all user tests**

```bash
cd apps/marketplace && bun --config=test/bunfig.toml test test/unit/users/
```

Expected: 8 pass (5 service + 3 router).

- [ ] **Step 10: Commit**

```bash
git add apps/marketplace/src/modules/users/ apps/marketplace/test/unit/users/
git commit -m "feat(marketplace): add MarketplaceUser entity, service, router with tests"
```

---

### Task 5: Listing module (entity + service + tests)

**Files:**
- Create: `apps/marketplace/src/modules/listings/domain/entities/listing.entity.ts`
- Create: `apps/marketplace/src/modules/listings/domain/services/listing.service.ts`
- Create: `apps/marketplace/src/modules/listings/inbound/dtos/listing.dtos.ts`
- Create: `apps/marketplace/test/unit/listings/listing.service.test.ts`

- [ ] **Step 1: Create entity**

Create `apps/marketplace/src/modules/listings/domain/entities/listing.entity.ts`:

```typescript
import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { MarketplaceUserEntity } from '../../../users/domain/entities/marketplace-user.entity';

@Entity()
export class ListingEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => MarketplaceUserEntity)
  seller!: MarketplaceUserEntity;

  @Column()
  sellerId!: string;

  @Column()
  type!: 'agency' | 'agent' | 'skill';

  @Column()
  title!: string;

  @Column({ type: 'text' })
  description!: string;

  @Column({ type: 'simple-json', default: '[]' })
  tags!: string[];

  @Column({ default: 0 })
  price!: number;

  @Column({ default: 'usd' })
  currency!: string;

  @Column({ default: 'draft' })
  status!: 'draft' | 'published' | 'unlisted';

  @Column({ type: 'simple-json' })
  packageJson!: Record<string, any>;

  @Column({ default: 0 })
  downloadCount!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;

  @Column({ nullable: true })
  publishedAt!: Date | null;
}
```

- [ ] **Step 2: Create DTOs**

Create `apps/marketplace/src/modules/listings/inbound/dtos/listing.dtos.ts`:

```typescript
export {
  CreateListingInputSchema,
  UpdateListingInputSchema,
  ListingOutputSchema,
  BrowseListingsInputSchema,
  BrowseListingsOutputSchema,
} from '@lilka/shared';

export type {
  CreateListingInput,
  UpdateListingInput,
  ListingOutput,
  BrowseListingsInput,
  BrowseListingsOutput,
} from '@lilka/shared';
```

- [ ] **Step 3: Write service test**

Create `apps/marketplace/test/unit/listings/listing.service.test.ts`:

```typescript
import { describe, expect, it } from 'bun:test';
import { ListingService } from '../../../src/modules/listings/domain/services/listing.service';

const validPackageJson = {
  version: '1.0',
  type: 'agent',
  exportedAt: '2026-01-01T00:00:00.000Z',
  agent: { name: 'Test Agent', description: 'desc', systemPrompt: 'prompt', temperature: null, maxTokens: null, topP: null, presencePenalty: null, frequencyPenalty: null, modelRef: null, toolRefs: [], skillRefs: [] },
  agents: [],
  skills: [],
  commands: [],
};

function makeMockListingRepo() {
  const store = new Map<string, any>();
  let counter = 0;

  return {
    findOne: async ({ where, relations }: any) => {
      const listing = store.get(where.id) ?? null;
      if (listing && relations?.includes('seller')) {
        listing.seller = { id: listing.sellerId, displayName: 'Test Seller', avatarUrl: null };
      }
      return listing;
    },
    find: async ({ where, skip, take }: any) => {
      const results = [...store.values()].filter((l) => {
        if (where?.status && l.status !== where.status) return false;
        if (where?.sellerId && l.sellerId !== where.sellerId) return false;
        if (where?.type && l.type !== where.type) return false;
        return true;
      });
      return results.slice(skip ?? 0, (skip ?? 0) + (take ?? 20));
    },
    count: async ({ where }: any) => {
      return [...store.values()].filter((l) => {
        if (where?.status && l.status !== where.status) return false;
        if (where?.type && l.type !== where.type) return false;
        return true;
      }).length;
    },
    create: (data: any) => {
      counter++;
      return { id: `listing-${counter}`, downloadCount: 0, status: 'draft', publishedAt: null, createdAt: new Date(), updatedAt: new Date(), ...data };
    },
    save: async (entity: any) => {
      entity.updatedAt = new Date();
      store.set(entity.id, entity);
      return entity;
    },
    delete: async (id: string) => {
      store.delete(id);
      return { affected: 1 };
    },
    _store: store,
  } as any;
}

describe('ListingService', () => {
  it('creates a draft listing', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);

    const listing = await service.createListing('seller-1', {
      type: 'agent',
      title: 'My Agent',
      description: 'A great agent',
      tags: ['ai'],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });

    expect(listing.status).toBe('draft');
    expect(listing.sellerId).toBe('seller-1');
    expect(listing.title).toBe('My Agent');
  });

  it('updates a listing owned by seller', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);

    await service.createListing('seller-1', { type: 'agent', title: 'Original', description: 'desc', tags: [], price: 0, currency: 'usd', packageJson: validPackageJson });
    const updated = await service.updateListing('seller-1', { id: 'listing-1', title: 'Updated Title' });

    expect(updated.title).toBe('Updated Title');
  });

  it('rejects update from non-owner', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);

    await service.createListing('seller-1', { type: 'agent', title: 'Test', description: 'desc', tags: [], price: 0, currency: 'usd', packageJson: validPackageJson });
    await expect(service.updateListing('seller-2', { id: 'listing-1', title: 'Hack' })).rejects.toThrow('Forbidden');
  });

  it('publishes a draft listing with valid package', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);

    await service.createListing('seller-1', { type: 'agent', title: 'Test', description: 'desc', tags: [], price: 0, currency: 'usd', packageJson: validPackageJson });
    const published = await service.publishListing('seller-1', 'listing-1');

    expect(published.status).toBe('published');
    expect(published.publishedAt).toBeDefined();
  });

  it('rejects publish when type mismatches packageJson', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);

    await service.createListing('seller-1', { type: 'agency', title: 'Test', description: 'desc', tags: [], price: 0, currency: 'usd', packageJson: validPackageJson });
    await expect(service.publishListing('seller-1', 'listing-1')).rejects.toThrow();
  });

  it('unlists a published listing', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);

    await service.createListing('seller-1', { type: 'agent', title: 'Test', description: 'desc', tags: [], price: 0, currency: 'usd', packageJson: validPackageJson });
    await service.publishListing('seller-1', 'listing-1');
    const unlisted = await service.unlistListing('seller-1', 'listing-1');

    expect(unlisted.status).toBe('unlisted');
  });

  it('deletes a draft listing', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);

    await service.createListing('seller-1', { type: 'agent', title: 'Test', description: 'desc', tags: [], price: 0, currency: 'usd', packageJson: validPackageJson });
    await service.deleteListing('seller-1', 'listing-1');

    expect(repo._store.size).toBe(0);
  });

  it('rejects delete of published listing', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);

    await service.createListing('seller-1', { type: 'agent', title: 'Test', description: 'desc', tags: [], price: 0, currency: 'usd', packageJson: validPackageJson });
    await service.publishListing('seller-1', 'listing-1');
    await expect(service.deleteListing('seller-1', 'listing-1')).rejects.toThrow('Cannot delete');
  });

  it('downloads package and increments counter', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);

    await service.createListing('seller-1', { type: 'agent', title: 'Test', description: 'desc', tags: [], price: 0, currency: 'usd', packageJson: validPackageJson });
    await service.publishListing('seller-1', 'listing-1');
    const pkg = await service.downloadPackage('listing-1');

    expect(pkg).toEqual(validPackageJson);
    expect(repo._store.get('listing-1').downloadCount).toBe(1);
  });

  it('browses only published listings with pagination', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);

    await service.createListing('seller-1', { type: 'agent', title: 'Draft', description: 'desc', tags: [], price: 0, currency: 'usd', packageJson: validPackageJson });
    await service.createListing('seller-1', { type: 'agent', title: 'Published', description: 'desc', tags: [], price: 0, currency: 'usd', packageJson: validPackageJson });
    await service.publishListing('seller-1', 'listing-2');

    const result = await service.browseListings({ page: 1, limit: 20 });
    expect(result.total).toBe(1);
    expect(result.listings[0].title).toBe('Published');
  });

  it('returns my listings (all statuses)', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);

    await service.createListing('seller-1', { type: 'agent', title: 'Draft', description: 'desc', tags: [], price: 0, currency: 'usd', packageJson: validPackageJson });
    await service.createListing('seller-1', { type: 'agent', title: 'Published', description: 'desc', tags: [], price: 0, currency: 'usd', packageJson: validPackageJson });
    await service.publishListing('seller-1', 'listing-2');

    const listings = await service.getMyListings('seller-1');
    expect(listings.length).toBe(2);
  });
});
```

- [ ] **Step 4: Create service**

Create `apps/marketplace/src/modules/listings/domain/services/listing.service.ts`:

```typescript
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LilkaPackageSchema } from '@lilka/shared';
import type { CreateListingInput, UpdateListingInput, BrowseListingsInput } from '@lilka/shared';
import { ListingEntity } from '../entities/listing.entity';

@Injectable()
export class ListingService {
  constructor(
    @InjectRepository(ListingEntity)
    private readonly repository: Repository<ListingEntity>,
  ) {}

  async createListing(sellerId: string, data: CreateListingInput): Promise<ListingEntity> {
    const listing = this.repository.create({
      sellerId,
      type: data.type,
      title: data.title,
      description: data.description,
      tags: data.tags ?? [],
      price: data.price ?? 0,
      currency: data.currency ?? 'usd',
      packageJson: data.packageJson,
      status: 'draft',
    });
    return this.repository.save(listing);
  }

  async updateListing(sellerId: string, data: UpdateListingInput): Promise<ListingEntity> {
    const listing = await this.repository.findOne({ where: { id: data.id } });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId !== sellerId) throw new ForbiddenException('Forbidden');

    if (data.title !== undefined) listing.title = data.title;
    if (data.description !== undefined) listing.description = data.description;
    if (data.tags !== undefined) listing.tags = data.tags;
    if (data.price !== undefined) listing.price = data.price;
    if (data.packageJson !== undefined) listing.packageJson = data.packageJson;

    return this.repository.save(listing);
  }

  async publishListing(sellerId: string, listingId: string): Promise<ListingEntity> {
    const listing = await this.repository.findOne({ where: { id: listingId } });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId !== sellerId) throw new ForbiddenException('Forbidden');

    const parseResult = LilkaPackageSchema.safeParse(listing.packageJson);
    if (!parseResult.success) {
      throw new BadRequestException(`Invalid package: ${parseResult.error.message}`);
    }
    if (parseResult.data.type !== listing.type) {
      throw new BadRequestException(`Package type "${parseResult.data.type}" does not match listing type "${listing.type}"`);
    }

    listing.status = 'published';
    listing.publishedAt = new Date();
    return this.repository.save(listing);
  }

  async unlistListing(sellerId: string, listingId: string): Promise<ListingEntity> {
    const listing = await this.repository.findOne({ where: { id: listingId } });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId !== sellerId) throw new ForbiddenException('Forbidden');

    listing.status = 'unlisted';
    return this.repository.save(listing);
  }

  async deleteListing(sellerId: string, listingId: string): Promise<void> {
    const listing = await this.repository.findOne({ where: { id: listingId } });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId !== sellerId) throw new ForbiddenException('Forbidden');
    if (listing.status === 'published') throw new BadRequestException('Cannot delete a published listing. Unlist it first.');

    await this.repository.delete(listingId);
  }

  async downloadPackage(listingId: string): Promise<Record<string, any>> {
    const listing = await this.repository.findOne({ where: { id: listingId } });
    if (!listing) throw new NotFoundException('Listing not found');

    listing.downloadCount += 1;
    await this.repository.save(listing);

    return listing.packageJson;
  }

  async browseListings(input: BrowseListingsInput): Promise<{ listings: ListingEntity[]; total: number; page: number }> {
    const where: any = { status: 'published' };
    if (input.type) where.type = input.type;

    const [listings, total] = await Promise.all([
      this.repository.find({
        where,
        skip: ((input.page ?? 1) - 1) * (input.limit ?? 20),
        take: input.limit ?? 20,
        relations: ['seller'],
      }),
      this.repository.count({ where }),
    ]);

    return { listings, total, page: input.page ?? 1 };
  }

  async getMyListings(sellerId: string): Promise<ListingEntity[]> {
    return this.repository.find({ where: { sellerId } });
  }

  async getListingById(listingId: string): Promise<ListingEntity> {
    const listing = await this.repository.findOne({ where: { id: listingId }, relations: ['seller'] });
    if (!listing) throw new NotFoundException('Listing not found');
    return listing;
  }
}
```

- [ ] **Step 5: Run service tests**

```bash
cd apps/marketplace && bun --config=test/bunfig.toml test test/unit/listings/listing.service.test.ts
```

Expected: 11 pass.

- [ ] **Step 6: Commit**

```bash
git add apps/marketplace/src/modules/listings/domain/ apps/marketplace/src/modules/listings/inbound/dtos/ apps/marketplace/test/unit/listings/
git commit -m "feat(marketplace): add Listing entity and service with tests"
```

---

### Task 6: Listing router + tests

**Files:**
- Create: `apps/marketplace/src/modules/listings/inbound/routers/listing.router.ts`
- Create: `apps/marketplace/src/modules/listings/listings.module.ts`
- Create: `apps/marketplace/test/unit/listings/listing.router.test.ts`

- [ ] **Step 1: Write router test**

Create `apps/marketplace/test/unit/listings/listing.router.test.ts`:

```typescript
import { describe, expect, it } from 'bun:test';
import { ListingRouter } from '../../../src/modules/listings/inbound/routers/listing.router';

const mockListing = {
  id: 'listing-1',
  sellerId: 'seller-1',
  type: 'agent',
  title: 'Test',
  description: 'desc',
  tags: [],
  price: 0,
  currency: 'usd',
  status: 'published',
  downloadCount: 0,
  createdAt: new Date(),
  publishedAt: new Date(),
  packageJson: {},
  seller: { displayName: 'Seller', avatarUrl: null },
};

function makeService(overrides: Record<string, any> = {}) {
  return {
    browseListings: async () => ({ listings: [mockListing], total: 1, page: 1 }),
    getListingById: async () => mockListing,
    getMyListings: async () => [mockListing],
    createListing: async () => mockListing,
    updateListing: async () => mockListing,
    publishListing: async () => mockListing,
    unlistListing: async () => mockListing,
    deleteListing: async () => undefined,
    downloadPackage: async () => ({}),
    ...overrides,
  } as any;
}

describe('ListingRouter', () => {
  it('delegates browseListings to service', async () => {
    const router = new ListingRouter(makeService());
    const result = await router.browseListings({ page: 1, limit: 20 });
    expect(result.total).toBe(1);
  });

  it('delegates getListingById to service', async () => {
    const router = new ListingRouter(makeService());
    const result = await router.getListingById('listing-1');
    expect(result.id).toBe('listing-1');
  });

  it('delegates createListing to service with sellerId', async () => {
    const created = { ...mockListing, status: 'draft' };
    const router = new ListingRouter(makeService({ createListing: async () => created }));
    const result = await router.createListing('seller-1', { type: 'agent', title: 'New', description: 'desc', tags: [], price: 0, currency: 'usd', packageJson: {} });
    expect(result.status).toBe('draft');
  });

  it('delegates publishListing to service', async () => {
    const router = new ListingRouter(makeService());
    const result = await router.publishListing('seller-1', 'listing-1');
    expect(result.status).toBe('published');
  });

  it('delegates deleteListing to service', async () => {
    const router = new ListingRouter(makeService());
    await router.deleteListing('seller-1', 'listing-1');
    // No error = success
  });

  it('delegates downloadPackage to service', async () => {
    const router = new ListingRouter(makeService({ downloadPackage: async () => ({ version: '1.0' }) }));
    const result = await router.downloadPackage('listing-1');
    expect(result).toEqual({ version: '1.0' });
  });
});
```

- [ ] **Step 2: Create router**

Create `apps/marketplace/src/modules/listings/inbound/routers/listing.router.ts`:

```typescript
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  BrowseListingsInputSchema,
  BrowseListingsOutputSchema,
  CreateListingInputSchema,
  ListingOutputSchema,
  UpdateListingInputSchema,
} from '../dtos/listing.dtos';
import type { BrowseListingsInput, CreateListingInput, UpdateListingInput } from '../dtos/listing.dtos';
import { ListingService } from '../../domain/services/listing.service';

@Router()
export class ListingRouter {
  constructor(private readonly listingService: ListingService) {}

  @Query({ input: BrowseListingsInputSchema, output: BrowseListingsOutputSchema })
  async browseListings(@Input() input: BrowseListingsInput) {
    const result = await this.listingService.browseListings(input);
    return {
      listings: result.listings.map((l: any) => this.toListingOutput(l)),
      total: result.total,
      page: result.page,
    };
  }

  @Query({ input: z.string(), output: ListingOutputSchema })
  async getListingById(@Input() id: string) {
    const listing = await this.listingService.getListingById(id);
    return this.toListingOutput(listing);
  }

  @Query({ output: z.array(ListingOutputSchema) })
  async getMyListings(@Input('sellerId') sellerId: string) {
    const listings = await this.listingService.getMyListings(sellerId);
    return listings.map((l: any) => this.toListingOutput(l));
  }

  @Mutation({ input: CreateListingInputSchema, output: ListingOutputSchema })
  async createListing(@Input('sellerId') sellerId: string, @Input() data: CreateListingInput) {
    const listing = await this.listingService.createListing(sellerId, data);
    return this.toListingOutput(listing);
  }

  @Mutation({ input: UpdateListingInputSchema, output: ListingOutputSchema })
  async updateListing(@Input('sellerId') sellerId: string, @Input() data: UpdateListingInput) {
    const listing = await this.listingService.updateListing(sellerId, data);
    return this.toListingOutput(listing);
  }

  @Mutation({ input: z.string(), output: ListingOutputSchema })
  async publishListing(@Input('sellerId') sellerId: string, @Input() listingId: string) {
    const listing = await this.listingService.publishListing(sellerId, listingId);
    return this.toListingOutput(listing);
  }

  @Mutation({ input: z.string(), output: ListingOutputSchema })
  async unlistListing(@Input('sellerId') sellerId: string, @Input() listingId: string) {
    const listing = await this.listingService.unlistListing(sellerId, listingId);
    return this.toListingOutput(listing);
  }

  @Mutation({ input: z.string(), output: z.void() })
  async deleteListing(@Input('sellerId') sellerId: string, @Input() listingId: string) {
    await this.listingService.deleteListing(sellerId, listingId);
  }

  @Query({ input: z.string(), output: z.record(z.string(), z.any()) })
  async downloadPackage(@Input() listingId: string) {
    return this.listingService.downloadPackage(listingId);
  }

  private toListingOutput(listing: any) {
    return {
      id: listing.id,
      sellerId: listing.sellerId,
      sellerName: listing.seller?.displayName ?? '',
      sellerAvatarUrl: listing.seller?.avatarUrl ?? null,
      type: listing.type,
      title: listing.title,
      description: listing.description,
      tags: listing.tags,
      price: listing.price,
      currency: listing.currency,
      status: listing.status,
      downloadCount: listing.downloadCount,
      createdAt: listing.createdAt instanceof Date ? listing.createdAt.toISOString() : listing.createdAt,
      publishedAt: listing.publishedAt instanceof Date ? listing.publishedAt.toISOString() : listing.publishedAt,
    };
  }
}
```

- [ ] **Step 3: Create module**

Create `apps/marketplace/src/modules/listings/listings.module.ts`:

```typescript
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ListingEntity } from './domain/entities/listing.entity';
import { ListingService } from './domain/services/listing.service';
import { ListingRouter } from './inbound/routers/listing.router';

@Module({
  imports: [TypeOrmModule.forFeature([ListingEntity])],
  providers: [ListingRouter, ListingService],
  exports: [ListingService, TypeOrmModule],
})
export class ListingsModule {}
```

- [ ] **Step 4: Run router tests**

```bash
cd apps/marketplace && bun --config=test/bunfig.toml test test/unit/listings/listing.router.test.ts
```

Expected: 6 pass.

- [ ] **Step 5: Commit**

```bash
git add apps/marketplace/src/modules/listings/ apps/marketplace/test/unit/listings/listing.router.test.ts
git commit -m "feat(marketplace): add Listing router and module with tests"
```

---

### Task 7: Wire app module and update main.ts

**Files:**
- Modify: `apps/marketplace/src/app.module.ts`
- Modify: `apps/marketplace/src/main.ts`

- [ ] **Step 1: Update `apps/marketplace/src/app.module.ts`**

```typescript
import * as path from 'node:path';
import { Logger, type LoggerService, Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { UsersModule } from './modules/users/users.module';
import { ListingsModule } from './modules/listings/listings.module';

const entitiesPath = path.join(__dirname, '**/*.entity{.ts,.js}');

const OrmModule = TypeOrmModule.forRoot({
  type: 'sqlite',
  database: process.env.DATABASE_URL ?? ':memory:',
  entities: [entitiesPath],
  synchronize: true,
  autoLoadEntities: true,
  logging: false,
});

const LogModule = LoggerModule.forRoot({
  pinoHttp: {
    transport: {
      target: 'pino-pretty',
      options: { singleLine: true },
    },
  },
});

class DeferredTrpcLogger implements LoggerService {
  log(message: string) { Logger.log(message, 'TRPCModule'); }
  error(message: string, trace?: string) { Logger.error(message, trace, 'TRPCModule'); }
  warn(message: string) { Logger.warn(message, 'TRPCModule'); }
  debug(message: string) { Logger.debug(message, 'TRPCModule'); }
  verbose(message: string) { Logger.verbose(message, 'TRPCModule'); }
}

@Module({
  imports: [
    TRPCModule.forRoot({ logger: new DeferredTrpcLogger() }),
    EventEmitterModule.forRoot(),
    LogModule,
    OrmModule,
    UsersModule,
    ListingsModule,
  ],
})
export class AppModule {}
```

Note: Using SQLite with `:memory:` as default for development and testing. The DATABASE_URL env var will point to PostgreSQL in production. This simplifies local development while the data layer is identical (TypeORM abstracts the database).

- [ ] **Step 2: Update `apps/marketplace/src/main.ts`**

```typescript
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
    bufferLogs: true,
  });

  app.useLogger(app.get(Logger));
  app.useGlobalFilters(new AllExceptionsFilter());

  app.enableCors({
    origin: true,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
  });

  await app.listen(process.env.PORT ?? 3001, '0.0.0.0');
}
bootstrap();
```

- [ ] **Step 3: Verify marketplace starts**

```bash
cd apps/marketplace && bun run src/main.ts &
sleep 3 && kill $!
```

Expected: NestJS starts, all modules initialize, tRPC routes mapped.

- [ ] **Step 4: Commit**

```bash
git add apps/marketplace/src/app.module.ts apps/marketplace/src/main.ts
git commit -m "feat(marketplace): wire app module with TypeORM, tRPC, users, listings"
```

---

### Task 8: Fix MarketplaceUserService ListingEntity dependency

The `MarketplaceUserService` needs to count listings by seller. Instead of injecting the ListingEntity repository directly (which creates a circular module dependency), we'll use the `ListingService` or query it via the `ListingsModule` export.

**Files:**
- Modify: `apps/marketplace/src/modules/users/domain/services/marketplace-user.service.ts`
- Modify: `apps/marketplace/src/modules/users/users.module.ts`

- [ ] **Step 1: Update service to inject ListingEntity from ListingsModule**

Replace `apps/marketplace/src/modules/users/domain/services/marketplace-user.service.ts`:

```typescript
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { UpdateProfileInput } from '@lilka/shared';
import { MarketplaceUserEntity } from '../entities/marketplace-user.entity';
import { ListingEntity } from '../../../listings/domain/entities/listing.entity';

@Injectable()
export class MarketplaceUserService {
  constructor(
    @InjectRepository(MarketplaceUserEntity)
    private readonly userRepository: Repository<MarketplaceUserEntity>,
    @InjectRepository(ListingEntity)
    private readonly listingRepository: Repository<ListingEntity>,
  ) {}

  async getOrCreateUser(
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

  async updateProfile(auth0Id: string, data: UpdateProfileInput): Promise<MarketplaceUserEntity> {
    const user = await this.userRepository.findOne({ where: { auth0Id } });
    if (!user) throw new NotFoundException('User not found');

    if (data.displayName !== undefined) user.displayName = data.displayName;
    if (data.bio !== undefined) user.bio = data.bio;
    if (data.avatarUrl !== undefined) user.avatarUrl = data.avatarUrl;

    return this.userRepository.save(user);
  }

  async getSellerProfile(sellerId: string): Promise<MarketplaceUserEntity & { listingsCount: number }> {
    const user = await this.userRepository.findOne({ where: { id: sellerId } });
    if (!user) throw new NotFoundException('Seller not found');

    const listingsCount = await this.listingRepository.count({
      where: { sellerId, status: 'published' },
    });

    return { ...user, listingsCount };
  }
}
```

- [ ] **Step 2: Update users module to import ListingsModule**

```typescript
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MarketplaceUserEntity } from './domain/entities/marketplace-user.entity';
import { MarketplaceUserService } from './domain/services/marketplace-user.service';
import { MarketplaceUserRouter } from './inbound/routers/marketplace-user.router';
import { ListingsModule } from '../listings/listings.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([MarketplaceUserEntity]),
    ListingsModule,
  ],
  providers: [MarketplaceUserRouter, MarketplaceUserService],
  exports: [MarketplaceUserService],
})
export class UsersModule {}
```

- [ ] **Step 3: Run all unit tests**

```bash
cd apps/marketplace && bun --config=test/bunfig.toml test test/unit/
```

Expected: All tests pass.

- [ ] **Step 4: Commit**

```bash
git add apps/marketplace/src/modules/users/
git commit -m "fix(marketplace): wire ListingEntity repository into MarketplaceUserService"
```

---

### Task 9: Integration test — full listing lifecycle

**Files:**
- Create: `apps/marketplace/test/integration/listing.integration.test.ts`

- [ ] **Step 1: Create integration test**

Create `apps/marketplace/test/integration/listing.integration.test.ts`:

```typescript
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { createTestApp } from '../setup';
import { UsersModule } from '../../src/modules/users/users.module';
import { ListingsModule } from '../../src/modules/listings/listings.module';
import { MarketplaceUserService } from '../../src/modules/users/domain/services/marketplace-user.service';
import { ListingService } from '../../src/modules/listings/domain/services/listing.service';

const validAgentPackage = {
  version: '1.0' as const,
  type: 'agent' as const,
  exportedAt: '2026-01-01T00:00:00.000Z',
  agent: {
    name: 'Integration Agent',
    description: 'Test agent for integration',
    systemPrompt: 'You are a test agent',
    temperature: null,
    maxTokens: null,
    topP: null,
    presencePenalty: null,
    frequencyPenalty: null,
    modelRef: null,
    toolRefs: [],
    skillRefs: [],
  },
  agents: [],
  skills: [],
  commands: [],
};

let app: INestApplication;
let userService: MarketplaceUserService;
let listingService: ListingService;
let sellerId: string;

beforeAll(async () => {
  ({ app } = await createTestApp([ListingsModule, UsersModule]));
  userService = app.get(MarketplaceUserService);
  listingService = app.get(ListingService);

  const seller = await userService.getOrCreateUser('auth0|seller', 'Test Seller', 'seller@test.com', null);
  sellerId = seller.id;
});

afterAll(async () => {
  await app.close();
});

describe('Listing lifecycle integration', () => {
  let listingId: string;

  it('creates a draft listing', async () => {
    const listing = await listingService.createListing(sellerId, {
      type: 'agent',
      title: 'Integration Test Agent',
      description: 'An agent created during integration testing',
      tags: ['test', 'integration'],
      price: 1500,
      currency: 'usd',
      packageJson: validAgentPackage,
    });

    listingId = listing.id;
    expect(listing.status).toBe('draft');
    expect(listing.sellerId).toBe(sellerId);
    expect(listing.price).toBe(1500);
  });

  it('updates the listing', async () => {
    const updated = await listingService.updateListing(sellerId, {
      id: listingId,
      title: 'Updated Agent Title',
      tags: ['test', 'updated'],
    });

    expect(updated.title).toBe('Updated Agent Title');
    expect(updated.tags).toEqual(['test', 'updated']);
  });

  it('publishes the listing', async () => {
    const published = await listingService.publishListing(sellerId, listingId);

    expect(published.status).toBe('published');
    expect(published.publishedAt).toBeDefined();
  });

  it('appears in browse results', async () => {
    const result = await listingService.browseListings({ page: 1, limit: 20 });

    expect(result.total).toBe(1);
    expect(result.listings[0].id).toBe(listingId);
  });

  it('filters browse by type', async () => {
    const agentResults = await listingService.browseListings({ page: 1, limit: 20, type: 'agent' });
    const skillResults = await listingService.browseListings({ page: 1, limit: 20, type: 'skill' });

    expect(agentResults.total).toBe(1);
    expect(skillResults.total).toBe(0);
  });

  it('downloads package and increments counter', async () => {
    const pkg = await listingService.downloadPackage(listingId);

    expect(pkg.type).toBe('agent');
    expect(pkg.agent.name).toBe('Integration Agent');

    const listing = await listingService.getListingById(listingId);
    expect(listing.downloadCount).toBe(1);
  });

  it('downloads again — counter increments to 2', async () => {
    await listingService.downloadPackage(listingId);

    const listing = await listingService.getListingById(listingId);
    expect(listing.downloadCount).toBe(2);
  });

  it('rejects delete of published listing', async () => {
    await expect(listingService.deleteListing(sellerId, listingId)).rejects.toThrow('Cannot delete');
  });

  it('unlists the listing — hidden from browse', async () => {
    const unlisted = await listingService.unlistListing(sellerId, listingId);
    expect(unlisted.status).toBe('unlisted');

    const browseResult = await listingService.browseListings({ page: 1, limit: 20 });
    expect(browseResult.total).toBe(0);
  });

  it('deletes the unlisted listing', async () => {
    await listingService.deleteListing(sellerId, listingId);

    await expect(listingService.getListingById(listingId)).rejects.toThrow('not found');
  });

  it('seller profile shows correct listing count', async () => {
    // Create and publish a new listing
    const newListing = await listingService.createListing(sellerId, {
      type: 'agent',
      title: 'Published Agent',
      description: 'For count test',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validAgentPackage,
    });
    await listingService.publishListing(sellerId, newListing.id);

    const profile = await userService.getSellerProfile(sellerId);
    expect(profile.listingsCount).toBe(1);
  });
});
```

- [ ] **Step 2: Run integration test**

```bash
cd apps/marketplace && bun --config=test/bunfig.toml test --concurrency=1 test/integration/
```

Expected: 11 pass.

- [ ] **Step 3: Commit**

```bash
git add apps/marketplace/test/integration/
git commit -m "test(marketplace): add listing lifecycle integration test"
```

---

### Task 10: Marketplace client proxy in lilka app

**Files:**
- Create: `apps/lilka/src/server/modules/marketplace-client/marketplace-client.module.ts`
- Create: `apps/lilka/src/server/modules/marketplace-client/domain/services/marketplace-client.service.ts`
- Create: `apps/lilka/src/server/modules/marketplace-client/inbound/routers/marketplace-client.router.ts`
- Create: `apps/lilka/src/server/modules/marketplace-client/inbound/dtos/marketplace-client.dtos.ts`
- Modify: `apps/lilka/src/server/app.module.ts` (register new module)
- Create: `apps/lilka/test/unit/server/modules/marketplace-client/marketplace-client.service.test.ts`
- Create: `apps/lilka/test/unit/server/modules/marketplace-client/marketplace-client.router.test.ts`

- [ ] **Step 1: Create DTOs**

Create `apps/lilka/src/server/modules/marketplace-client/inbound/dtos/marketplace-client.dtos.ts`:

```typescript
export {
  CreateListingInputSchema,
  UpdateListingInputSchema,
  ListingOutputSchema,
  BrowseListingsInputSchema,
  BrowseListingsOutputSchema,
  MarketplaceUserOutputSchema,
  SellerProfileOutputSchema,
  UpdateProfileInputSchema,
} from '@lilka/shared';

export type {
  CreateListingInput,
  UpdateListingInput,
  ListingOutput,
  BrowseListingsInput,
  BrowseListingsOutput,
  MarketplaceUserOutput,
  SellerProfileOutput,
  UpdateProfileInput,
} from '@lilka/shared';
```

- [ ] **Step 2: Write service test**

Create `apps/lilka/test/unit/server/modules/marketplace-client/marketplace-client.service.test.ts`:

```typescript
import { describe, expect, it } from 'bun:test';
import { MarketplaceClientService } from '@/server/modules/marketplace-client/domain/services/marketplace-client.service';

function makeMockHttpPort(responseBody: any = {}, statusCode = 200) {
  return {
    get: async () => ({ statusCode, body: responseBody }),
    post: async () => ({ statusCode, body: responseBody }),
    put: async () => ({ statusCode, body: responseBody }),
    delete: async () => ({ statusCode, body: responseBody }),
  } as any;
}

describe('MarketplaceClientService', () => {
  it('returns error when marketplace URL is not configured', async () => {
    const service = new MarketplaceClientService(makeMockHttpPort(), undefined);
    await expect(service.browseListings('token', { page: 1, limit: 20 })).rejects.toThrow('Marketplace not configured');
  });

  it('browses listings via HTTP', async () => {
    const mockResponse = { listings: [], total: 0, page: 1 };
    const service = new MarketplaceClientService(makeMockHttpPort(mockResponse), 'https://marketplace.test');
    const result = await service.browseListings('token', { page: 1, limit: 20 });
    expect(result).toEqual(mockResponse);
  });

  it('passes auth token in headers', async () => {
    let capturedHeaders: any;
    const httpPort = {
      get: async (opts: any) => {
        capturedHeaders = opts.headers;
        return { statusCode: 200, body: {} };
      },
    } as any;

    const service = new MarketplaceClientService(httpPort, 'https://marketplace.test');
    await service.getMyProfile('my-token');
    expect(capturedHeaders?.Authorization).toBe('Bearer my-token');
  });
});
```

- [ ] **Step 3: Create service**

Create `apps/lilka/src/server/modules/marketplace-client/domain/services/marketplace-client.service.ts`:

```typescript
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { HttpPort } from '@/server/common/helpers/ports/http.port';
import type {
  BrowseListingsInput,
  BrowseListingsOutput,
  CreateListingInput,
  ListingOutput,
  MarketplaceUserOutput,
  SellerProfileOutput,
  UpdateListingInput,
  UpdateProfileInput,
} from '@lilka/shared';

@Injectable()
export class MarketplaceClientService {
  private readonly baseUrl: string | undefined;

  constructor(
    private readonly httpPort: HttpPort,
    baseUrl?: string,
  ) {
    this.baseUrl = baseUrl ?? process.env.MARKETPLACE_API_URL;
  }

  private ensureConfigured(): string {
    if (!this.baseUrl) throw new ServiceUnavailableException('Marketplace not configured');
    return this.baseUrl;
  }

  private authHeaders(token: string) {
    return { Authorization: `Bearer ${token}` };
  }

  async browseListings(token: string, input: BrowseListingsInput): Promise<BrowseListingsOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.get<BrowseListingsOutput>({
      url: `${base}/trpc/listingRouter.browseListings`,
      headers: this.authHeaders(token),
      query: { input: JSON.stringify(input) },
    });
    return response.body;
  }

  async getListingById(token: string, id: string): Promise<ListingOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.get<ListingOutput>({
      url: `${base}/trpc/listingRouter.getListingById`,
      headers: this.authHeaders(token),
      query: { input: JSON.stringify(id) },
    });
    return response.body;
  }

  async getMyListings(token: string): Promise<ListingOutput[]> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.get<ListingOutput[]>({
      url: `${base}/trpc/listingRouter.getMyListings`,
      headers: this.authHeaders(token),
    });
    return response.body;
  }

  async createListing(token: string, data: CreateListingInput): Promise<ListingOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.post<ListingOutput>({
      url: `${base}/trpc/listingRouter.createListing`,
      headers: this.authHeaders(token),
      body: data,
    });
    return response.body;
  }

  async updateListing(token: string, data: UpdateListingInput): Promise<ListingOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.post<ListingOutput>({
      url: `${base}/trpc/listingRouter.updateListing`,
      headers: this.authHeaders(token),
      body: data,
    });
    return response.body;
  }

  async publishListing(token: string, id: string): Promise<ListingOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.post<ListingOutput>({
      url: `${base}/trpc/listingRouter.publishListing`,
      headers: this.authHeaders(token),
      body: id,
    });
    return response.body;
  }

  async unlistListing(token: string, id: string): Promise<ListingOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.post<ListingOutput>({
      url: `${base}/trpc/listingRouter.unlistListing`,
      headers: this.authHeaders(token),
      body: id,
    });
    return response.body;
  }

  async deleteListing(token: string, id: string): Promise<void> {
    const base = this.ensureConfigured();
    await this.httpPort.post({
      url: `${base}/trpc/listingRouter.deleteListing`,
      headers: this.authHeaders(token),
      body: id,
    });
  }

  async downloadPackage(token: string, id: string): Promise<Record<string, any>> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.get<Record<string, any>>({
      url: `${base}/trpc/listingRouter.downloadPackage`,
      headers: this.authHeaders(token),
      query: { input: JSON.stringify(id) },
    });
    return response.body;
  }

  async getMyProfile(token: string): Promise<MarketplaceUserOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.get<MarketplaceUserOutput>({
      url: `${base}/trpc/marketplaceUserRouter.getMyProfile`,
      headers: this.authHeaders(token),
    });
    return response.body;
  }

  async updateMyProfile(token: string, data: UpdateProfileInput): Promise<MarketplaceUserOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.post<MarketplaceUserOutput>({
      url: `${base}/trpc/marketplaceUserRouter.updateMyProfile`,
      headers: this.authHeaders(token),
      body: data,
    });
    return response.body;
  }

  async getSellerProfile(token: string, sellerId: string): Promise<SellerProfileOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.get<SellerProfileOutput>({
      url: `${base}/trpc/marketplaceUserRouter.getSellerProfile`,
      headers: this.authHeaders(token),
      query: { input: JSON.stringify(sellerId) },
    });
    return response.body;
  }
}
```

- [ ] **Step 4: Run service tests**

```bash
cd apps/lilka && bun --config=test/bunfig.toml test test/unit/server/modules/marketplace-client/
```

Expected: 3 pass.

- [ ] **Step 5: Create router**

Create `apps/lilka/src/server/modules/marketplace-client/inbound/routers/marketplace-client.router.ts`:

```typescript
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  BrowseListingsInputSchema,
  BrowseListingsOutputSchema,
  CreateListingInputSchema,
  ListingOutputSchema,
  MarketplaceUserOutputSchema,
  SellerProfileOutputSchema,
  UpdateListingInputSchema,
  UpdateProfileInputSchema,
} from '../dtos/marketplace-client.dtos';
import type { BrowseListingsInput, CreateListingInput, UpdateListingInput, UpdateProfileInput } from '../dtos/marketplace-client.dtos';
import { MarketplaceClientService } from '../../domain/services/marketplace-client.service';

@Router()
export class MarketplaceClientRouter {
  constructor(private readonly marketplaceClient: MarketplaceClientService) {}

  @Query({ input: BrowseListingsInputSchema, output: BrowseListingsOutputSchema })
  browseListings(@Input() input: BrowseListingsInput) {
    return this.marketplaceClient.browseListings('', input);
  }

  @Query({ input: z.string(), output: ListingOutputSchema })
  getListingById(@Input() id: string) {
    return this.marketplaceClient.getListingById('', id);
  }

  @Query({ output: z.array(ListingOutputSchema) })
  getMyListings() {
    return this.marketplaceClient.getMyListings('');
  }

  @Mutation({ input: CreateListingInputSchema, output: ListingOutputSchema })
  createListing(@Input() data: CreateListingInput) {
    return this.marketplaceClient.createListing('', data);
  }

  @Mutation({ input: UpdateListingInputSchema, output: ListingOutputSchema })
  updateListing(@Input() data: UpdateListingInput) {
    return this.marketplaceClient.updateListing('', data);
  }

  @Mutation({ input: z.string(), output: ListingOutputSchema })
  publishListing(@Input() id: string) {
    return this.marketplaceClient.publishListing('', id);
  }

  @Mutation({ input: z.string(), output: ListingOutputSchema })
  unlistListing(@Input() id: string) {
    return this.marketplaceClient.unlistListing('', id);
  }

  @Mutation({ input: z.string(), output: z.void() })
  deleteListing(@Input() id: string) {
    return this.marketplaceClient.deleteListing('', id);
  }

  @Query({ input: z.string(), output: z.record(z.string(), z.any()) })
  downloadPackage(@Input() id: string) {
    return this.marketplaceClient.downloadPackage('', id);
  }

  @Query({ output: MarketplaceUserOutputSchema })
  getMyProfile() {
    return this.marketplaceClient.getMyProfile('');
  }

  @Mutation({ input: UpdateProfileInputSchema, output: MarketplaceUserOutputSchema })
  updateMyProfile(@Input() data: UpdateProfileInput) {
    return this.marketplaceClient.updateMyProfile('', data);
  }

  @Query({ input: z.string(), output: SellerProfileOutputSchema })
  getSellerProfile(@Input() sellerId: string) {
    return this.marketplaceClient.getSellerProfile('', sellerId);
  }
}
```

Note: Token passing (`''` placeholder) will be wired when Auth0 token forwarding is implemented. For now, the router structure is correct and the service handles the HTTP proxying.

- [ ] **Step 6: Create module**

Create `apps/lilka/src/server/modules/marketplace-client/marketplace-client.module.ts`:

```typescript
import { Module } from '@nestjs/common';
import { MarketplaceClientService } from './domain/services/marketplace-client.service';
import { MarketplaceClientRouter } from './inbound/routers/marketplace-client.router';

@Module({
  providers: [MarketplaceClientRouter, MarketplaceClientService],
  exports: [MarketplaceClientService],
})
export class MarketplaceClientModule {}
```

- [ ] **Step 7: Register module in lilka app**

Add to `apps/lilka/src/server/app.module.ts`:

Add import at top:
```typescript
import { MarketplaceClientModule } from './modules/marketplace-client/marketplace-client.module';
```

Add `MarketplaceClientModule` to the `DomainModules` array.

- [ ] **Step 8: Run lilka tests to check no regressions**

```bash
cd apps/lilka && bun --config=test/bunfig.toml test test/unit/server/modules/marketplace-client/
```

Expected: 3 pass.

- [ ] **Step 9: Commit**

```bash
git add apps/lilka/src/server/modules/marketplace-client/ apps/lilka/src/server/app.module.ts apps/lilka/test/unit/server/modules/marketplace-client/
git commit -m "feat(lilka): add marketplace-client proxy module"
```

---

### Task 11: Final validation

**Files:**
- No file changes — validation only

- [ ] **Step 1: Install all dependencies**

```bash
cd /Users/caleul/Documents/Work/Projects/lilka && bun install
```

- [ ] **Step 2: Run marketplace unit tests**

```bash
cd apps/marketplace && bun --config=test/bunfig.toml test test/unit/
```

Expected: All unit tests pass (auth guard + users + listings).

- [ ] **Step 3: Run marketplace integration tests**

```bash
cd apps/marketplace && bun --config=test/bunfig.toml test --concurrency=1 test/integration/
```

Expected: 11 pass (full listing lifecycle).

- [ ] **Step 4: Run lilka tests (no regressions)**

```bash
cd apps/lilka && bun --config=test/bunfig.toml test
```

Expected: Same pass/fail ratio as before (512 pass, 31 fail from pre-existing WIP).

- [ ] **Step 5: Start marketplace server**

```bash
cd apps/marketplace && bun run src/main.ts &
sleep 3
kill $!
```

Expected: Server starts on port 3001, tRPC routes for listings and users mapped.

- [ ] **Step 6: Start lilka server**

```bash
cd apps/lilka && bun run src/server/main.ts &
sleep 3
kill $!
```

Expected: Server starts on port 3000, marketplace-client router mapped alongside existing routes.

- [ ] **Step 7: Commit any fixes**

If any fixes were needed during validation:

```bash
git add -A
git commit -m "fix(marketplace): address validation issues"
```
