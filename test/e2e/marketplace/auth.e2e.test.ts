import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createTRPCClient, httpLink } from '@trpc/client';
import { ListingsModule } from '@/server/marketplace/listings/listings.module';
import { UsersModule } from '@/server/marketplace/users/users.module';
import { createMarketplaceE2EApp } from './setup';

let app: any;
let baseUrl: string;
let trpc: any;

const validAgentPackage = {
  manifestVersion: '1.0' as const,
  semver: '1.0.0',
  entrypoint: {
    kind: 'agent' as const,
    name: 'Unauthenticated Agent',
  },
  type: 'agent' as const,
  exportedAt: '2026-01-01T00:00:00.000Z',
  agent: {
    name: 'Unauthenticated Agent',
    description: 'Test agent for unauthenticated marketplace checks',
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

beforeAll(async () => {
  ({ app, baseUrl } = await createMarketplaceE2EApp([ListingsModule, UsersModule]));

  trpc = createTRPCClient<any>({
    links: [
      httpLink({
        url: `${baseUrl}/trpc`,
      }),
    ],
  });
});

afterAll(async () => {
  await app.close();
});

describe('Marketplace auth E2E', () => {
  it('rejects listing mutations without Authorization when API_DEV_AUTH is not enabled', async () => {
    await expect(
      trpc.listingRouter.createListing.mutate({
        type: 'agent',
        title: 'Unauthenticated Agent',
        description: 'Created without auth',
        tags: [],
        price: 0,
        currency: 'usd',
        packageJson: validAgentPackage,
      }),
    ).rejects.toThrow('Authentication required');

    await expect(trpc.listingRouter.updateListing.mutate({ id: 'listing-1', title: 'No auth update' })).rejects.toThrow('Authentication required');
    await expect(trpc.listingRouter.publishListing.mutate({ id: 'listing-1' })).rejects.toThrow('Authentication required');
    await expect(trpc.listingRouter.unlistListing.mutate({ id: 'listing-1' })).rejects.toThrow('Authentication required');
    await expect(trpc.listingRouter.deleteListing.mutate({ id: 'listing-1' })).rejects.toThrow('Authentication required');
  });
});
