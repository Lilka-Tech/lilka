import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { Repository } from 'typeorm';
import { z } from 'zod';
import { MarketplaceCatalogService } from '@/server/lilka/marketplace-catalog/application/marketplace-catalog.service';
import { FreeGitPublicationService } from '../application/free-git-publication.service';
import { OpenVsxAppearanceService } from '../application/openvsx-appearance.service';
import { LinePublicPreviewSchema, linePublicPreview } from '../domain/agency-public-preview';
import {
  PublicationRepositoriesOutputSchema,
  type PublishFreePackageInput,
  PublishFreePackageInputSchema,
  PublishFreePackageOutputSchema,
} from '../domain/free-publication.schema';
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
import {
  type InstallOpenVsxAppearanceInput,
  InstallOpenVsxAppearanceInputSchema,
  InstallOpenVsxAppearanceOutputSchema,
  type PreviewOpenVsxThemeInput,
  PreviewOpenVsxThemeInputSchema,
  PreviewOpenVsxThemeOutputSchema,
  type SearchOpenVsxAppearancesInput,
  SearchOpenVsxAppearancesInputSchema,
  SearchOpenVsxAppearancesOutputSchema,
} from '../domain/openvsx-appearance.schema';

@Router()
export class MarketplaceCatalogRouter {
  constructor(
    private readonly catalog: MarketplaceCatalogService,
    private readonly publication: FreeGitPublicationService,
    private readonly openVsx: OpenVsxAppearanceService,
    @InjectRepository(MarketplaceInstallationEntity) private readonly installations: Repository<MarketplaceInstallationEntity>,
  ) {}

  @Query({ output: PublicationRepositoriesOutputSchema })
  publicationRepositories() {
    return this.publication.repositories().catch(throwPublicationError);
  }

  @Mutation({ input: PublishFreePackageInputSchema, output: PublishFreePackageOutputSchema })
  publishFreePackage(@Input() input: PublishFreePackageInput) {
    return this.publication.publish(input).catch(throwPublicationError);
  }

  @Query({ output: z.array(z.unknown()) })
  listMarketplaceInstallations() {
    return this.installations.find({ order: { updatedAt: 'DESC' } });
  }

  @Mutation({
    input: z.object({
      catalog: z.enum(['public', 'paid']),
      artifactType: z.enum(['agent', 'line', 'skill', 'plugin', 'theme', 'iconTheme', 'tool', 'toolPack', 'hook']),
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

  @Query({ input: DownloadMarketplacePackageInputSchema, output: LinePublicPreviewSchema })
  async previewMarketplaceLine(@Input() input: DownloadMarketplacePackageInput) {
    const artifact = await this.catalog.download(input);
    return linePublicPreview(artifact.packageJson);
  }

  @Mutation({ input: InstallGitPluginInputSchema, output: z.unknown() })
  installGitPlugin(@Input() input: z.infer<typeof InstallGitPluginInputSchema>) {
    return this.catalog.installGitPlugin(input);
  }

  @Query({ input: SearchOpenVsxAppearancesInputSchema, output: SearchOpenVsxAppearancesOutputSchema })
  searchOpenVsxAppearances(@Input() input: SearchOpenVsxAppearancesInput) {
    return this.openVsx.search(input).catch(throwPublicationError);
  }

  @Query({ input: PreviewOpenVsxThemeInputSchema, output: PreviewOpenVsxThemeOutputSchema })
  previewOpenVsxTheme(@Input() input: PreviewOpenVsxThemeInput) {
    return this.openVsx.previewTheme(input).catch(throwPublicationError);
  }

  @Mutation({ input: InstallOpenVsxAppearanceInputSchema, output: InstallOpenVsxAppearanceOutputSchema })
  installOpenVsxAppearance(@Input() input: InstallOpenVsxAppearanceInput) {
    return this.openVsx.install(input).catch(throwPublicationError);
  }
}

function throwPublicationError(error: unknown): never {
  if (error instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
  if (error instanceof ConflictException) throw new TRPCError({ code: 'CONFLICT', message: error.message, cause: error });
  if (error instanceof ForbiddenException) throw new TRPCError({ code: 'FORBIDDEN', message: error.message, cause: error });
  if (error instanceof NotFoundException) throw new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error });
  throw error;
}
