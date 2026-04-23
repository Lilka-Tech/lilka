import { beforeEach, describe, expect, it } from 'bun:test';
import { LISTING_FIXTURES } from '@/server/shared/seed/fixtures/listings.fixture';
import { ListingSeeder } from '@/server/shared/seed/seeders/listing.seeder';

class FakeCreateListingUseCase {
  calls: Array<{ sellerId: string; data: { title: string; type: string; packageJson: Record<string, unknown> } }> = [];
  async execute(sellerId: string, data: { title: string; type: string; packageJson: Record<string, unknown> }) {
    this.calls.push({ sellerId, data });
    return { id: `listing-${this.calls.length}`, ...data };
  }
}

class FakeGetMyListingsUseCase {
  existing: Array<{ title: string }> = [];
  async execute(_sellerId: string) {
    return this.existing;
  }
}

class FakeGetOrCreateSeller {
  async execute() {
    return { id: 'seller-1' };
  }
}

function makeAllAgents() {
  return [
    { id: 'agent-1', name: 'Web Research', description: 'd', systemPrompt: 'p' },
    { id: 'agent-2', name: 'Code Reviewer', description: 'd', systemPrompt: 'p' },
    { id: 'agent-3', name: 'Email Writer', description: 'd', systemPrompt: 'p' },
    { id: 'agent-4', name: 'Data Analyst', description: 'd', systemPrompt: 'p' },
    { id: 'agent-5', name: 'Creative Writer', description: 'd', systemPrompt: 'p' },
  ];
}

function makeAllAgencies() {
  return [
    { id: 'agency-1', name: 'Product Research Pipeline', description: 'd' },
    { id: 'agency-2', name: 'Content Workflow', description: 'd' },
  ];
}

const noopLogger = {
  setContext: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
  trace: () => {},
  fatal: () => {},
};

describe('ListingSeeder', () => {
  let create: FakeCreateListingUseCase;
  let query: FakeGetMyListingsUseCase;
  let seller: FakeGetOrCreateSeller;
  let seeder: ListingSeeder;

  beforeEach(() => {
    create = new FakeCreateListingUseCase();
    query = new FakeGetMyListingsUseCase();
    seller = new FakeGetOrCreateSeller();
    seeder = new ListingSeeder(
      // biome-ignore lint/suspicious/noExplicitAny: fake for unit test
      seller as any,
      // biome-ignore lint/suspicious/noExplicitAny: fake for unit test
      query as any,
      // biome-ignore lint/suspicious/noExplicitAny: fake for unit test
      { execute: async () => makeAllAgents() } as any,
      // biome-ignore lint/suspicious/noExplicitAny: fake for unit test
      { execute: async () => makeAllAgencies() } as any,
      // biome-ignore lint/suspicious/noExplicitAny: fake for unit test
      create as any,
      // biome-ignore lint/suspicious/noExplicitAny: fake for unit test
      noopLogger as any,
    );
  });

  it(`publishes all ${LISTING_FIXTURES.length} listings when DB empty`, async () => {
    await seeder.run();
    expect(create.calls.length).toBe(LISTING_FIXTURES.length);
  });

  it('idempotent — skips by title', async () => {
    query.existing = LISTING_FIXTURES.map((f) => ({ title: f.title }));
    await seeder.run();
    expect(create.calls.length).toBe(0);
  });

  it('builds agent packageJson with required Tier-0 fields', async () => {
    await seeder.run();
    const agentListing = create.calls.find((c) => c.data.type === 'agent');
    expect(agentListing).toBeDefined();
    const pkg = agentListing!.data.packageJson;
    expect(pkg.manifestVersion).toBe('1.0');
    expect(pkg.semver).toBe('1.0.0');
    expect(pkg.entrypoint).toEqual({ kind: 'agent', name: expect.any(String) });
    expect(pkg.type).toBe('agent');
  });

  it('builds agency packageJson with flow entrypoint', async () => {
    await seeder.run();
    const agencyListing = create.calls.find((c) => c.data.type === 'agency');
    expect(agencyListing).toBeDefined();
    const pkg = agencyListing!.data.packageJson;
    expect((pkg.entrypoint as { kind: string }).kind).toBe('flow');
    expect(pkg.type).toBe('agency');
  });

  it('has scope "marketplace"', () => {
    expect(seeder.scope).toBe('marketplace');
  });

  it('uses seller id from GetOrCreateSeller', async () => {
    await seeder.run();
    expect(create.calls[0]?.sellerId).toBe('seller-1');
  });
});
