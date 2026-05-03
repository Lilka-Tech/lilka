import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import { CreateListingUseCase } from '@/server/marketplace/listings/domain/use-cases/create-listing.use-case';
import { GetMyListingsUseCase } from '@/server/marketplace/listings/domain/use-cases/get-my-listings.use-case';
import type { MarketplaceArtifact } from '@/server/shared/schemas/marketplace-artifact-schemas';
import { LISTING_FIXTURES, type ListingFixture } from '../fixtures/listings.fixture';
import type { Seeder } from '../seed.types';

@Injectable()
export class ListingSeeder implements Seeder {
  readonly name = 'ListingSeeder';
  readonly scope = 'marketplace' as const;

  constructor(
    private readonly getOrCreateSeller: GetOrCreateUserProfileUseCase,
    private readonly getMyListings: GetMyListingsUseCase,
    private readonly queryAgents: QueryAgentsUseCase,
    private readonly queryAgencies: QueryAgenciesUseCase,
    private readonly createListing: CreateListingUseCase,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ListingSeeder.name);
  }

  async run(): Promise<void> {
    const seller = await this.getOrCreateSeller.execute();
    const existing = await this.getMyListings.execute(seller.id);
    const existingTitles = new Set(existing.map((l) => l.title));

    const agents = await this.queryAgents.execute();
    const [agenciesResult, agenciesErr] = await this.queryAgencies.execute();
    if (agenciesErr) throw agenciesErr;
    const agencies = agenciesResult ?? [];
    const agentByName = new Map(agents.map((a) => [a.name, a]));
    const agencyByName = new Map(agencies.map((a) => [a.name, a]));

    for (const fixture of LISTING_FIXTURES) {
      if (existingTitles.has(fixture.title)) {
        this.logger.info(`skip ${fixture.title}`);
        continue;
      }

      const packageJson = this.buildPackageJson(fixture, agentByName, agencyByName);
      if (!packageJson) continue;

      await this.createListing.execute(seller.id, {
        type: fixture.entityType,
        title: fixture.title,
        description: fixture.description,
        tags: fixture.tags,
        price: fixture.priceCents,
        currency: 'usd',
        packageJson,
      });
      this.logger.info(`created ${fixture.title}`);
    }
  }

  async clear(): Promise<void> {
    this.logger.warn('clear() no-op for ListingSeeder — use DB tools.');
  }

  private buildPackageJson(
    fixture: ListingFixture,
    agentByName: Map<string, { id: string; name: string; description?: string | null; systemPrompt?: string | null }>,
    agencyByName: Map<string, { id: string; name: string; description?: string | null }>,
  ): MarketplaceArtifact | null {
    const exportedAt = new Date().toISOString();

    if (fixture.entityType === 'agent') {
      const agent = agentByName.get(fixture.entityName);
      if (!agent) {
        this.logger.warn(`Listing "${fixture.title}" references missing agent "${fixture.entityName}". Skipping.`);
        return null;
      }
      return {
        manifestVersion: '1.0',
        semver: '1.0.0',
        entrypoint: { kind: 'agent', name: agent.name },
        type: 'agent',
        exportedAt,
        agent: {
          name: agent.name,
          description: agent.description ?? '',
          systemPrompt: agent.systemPrompt ?? '',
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
    }

    const agency = agencyByName.get(fixture.entityName);
    if (!agency) {
      this.logger.warn(`Listing "${fixture.title}" references missing agency "${fixture.entityName}". Skipping.`);
      return null;
    }
    return {
      manifestVersion: '1.0',
      semver: '1.0.0',
      entrypoint: { kind: 'flow', name: agency.name },
      type: 'agency',
      exportedAt,
      agency: {
        name: agency.name,
        description: agency.description ?? '',
        outputFormat: 'md',
        steps: [],
      },
      agents: [],
      skills: [],
      commands: [],
    };
  }
}
