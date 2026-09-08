import { InjectRepository } from '@nestjs/typeorm';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { Repository } from 'typeorm';
import { z } from 'zod';
import { MarketplaceCatalogService } from '@/server/lilka/marketplace-catalog/application/marketplace-catalog.service';
import { AgencyPublicPreviewSchema, agencyPublicPreview } from '../domain/agency-public-preview';
import {
  type BrowseMarketplaceCatalogInput,
  BrowseMarketplaceCatalogInputSchema,
  type DownloadMarketplacePackageInput,
  DownloadMarketplacePackageInputSchema,
  DownloadMarketplacePackageOutputSchema,
  InstallGitPluginInputSchema,
  MarketplaceCatalogEntriesSchema,
} from '../domain/marketplace-catalog.schema';
import { MarketplaceInstallationEntity } from '../domain/marketplace-installation.entity';

@Router()
export class MarketplaceCatalogRouter {
  constructor(
    private readonly catalog: MarketplaceCatalogService,
    @InjectRepository(MarketplaceInstallationEntity) private readonly installations: Repository<MarketplaceInstallationEntity>,
  ) {}

  @Query({ output: z.array(z.unknown()) })
  listMarketplaceInstallations() {
    return this.installations.find({ order: { updatedAt: 'DESC' } });
  }

  @Mutation({
    input: z.object({
      catalog: z.enum(['public', 'paid']),
      artifactType: z.enum(['agent', 'agency', 'skill', 'plugin', 'theme', 'iconTheme', 'tool', 'toolPack']),
      catalogId: z.string().min(1),
      version: z.string().min(1),
      digest: z.string(),
      projectId: z.string().optional(),
      target: z.record(z.string(), z.unknown()).nullable().optional(),
    }),
    output: z.unknown(),
  })
  async recordMarketplaceInstallation(
    @Input()
    input: {
      catalog: 'public' | 'paid';
      artifactType: MarketplaceInstallationEntity['artifactType'];
      catalogId: string;
      version: string;
      digest: string;
      projectId?: string;
      target?: Record<string, unknown> | null;
    },
  ) {
    const projectScope = input.projectId ?? 'personal';
    const existing = await this.installations.findOneBy({
      catalog: input.catalog,
      artifactType: input.artifactType,
      catalogId: input.catalogId,
      projectScope,
    });
    return this.installations.save(
      this.installations.create({
        ...(existing ?? {}),
        ...input,
        digest: input.digest.replace(/^sha256:/, ''),
        projectScope,
        target: input.target ?? null,
      }),
    );
  }

  @Mutation({
    input: z.object({ catalog: z.enum(['public', 'paid']), artifactType: z.string(), catalogId: z.string(), projectId: z.string().optional() }),
    output: z.object({ success: z.boolean() }),
  })
  async forgetMarketplaceInstallation(@Input() input: { catalog: 'public' | 'paid'; artifactType: string; catalogId: string; projectId?: string }) {
    await this.installations.delete({
      catalog: input.catalog,
      artifactType: input.artifactType as MarketplaceInstallationEntity['artifactType'],
      catalogId: input.catalogId,
      projectScope: input.projectId ?? 'personal',
    });
    return { success: true };
  }

  @Query({ input: BrowseMarketplaceCatalogInputSchema, output: MarketplaceCatalogEntriesSchema })
  browseMarketplaceCatalog(@Input() input: BrowseMarketplaceCatalogInput) {
    return this.catalog.browse(input);
  }

  @Mutation({ input: DownloadMarketplacePackageInputSchema, output: DownloadMarketplacePackageOutputSchema })
  downloadMarketplacePackage(@Input() input: DownloadMarketplacePackageInput) {
    return this.catalog.download(input);
  }

  @Query({ input: DownloadMarketplacePackageInputSchema, output: AgencyPublicPreviewSchema })
  async previewMarketplaceAgency(@Input() input: DownloadMarketplacePackageInput) {
    const artifact = await this.catalog.download(input);
    return agencyPublicPreview(artifact.packageJson);
  }

  @Mutation({ input: InstallGitPluginInputSchema, output: z.unknown() })
  installGitPlugin(@Input() input: z.infer<typeof InstallGitPluginInputSchema>) {
    return this.catalog.installGitPlugin(input);
  }
}
