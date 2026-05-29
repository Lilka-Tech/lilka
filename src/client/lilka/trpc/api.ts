/**
 * API Server (port 3001) — tRPC type definition for the client.
 *
 * This mirrors the routers exposed by src/server/api.
 * Regenerate with: `npx nestjs-trpc generate --server api`
 */

import { initTRPC } from '@trpc/server';
import { z } from 'zod';

const t = initTRPC.create();
const publicProcedure = t.procedure;

import {
  AgencyCatalogEntryOutputSchema,
  BrowseAgencyCatalogInputSchema,
  BrowseAgencyCatalogOutputSchema,
  PublishAgencyInputSchema,
} from '../../../server/api/agency-catalog/inbound/dtos/agency-catalog.dto';
import {
  AppearanceIconPayloadSchema,
  AppearanceIconResponseSchema,
  AppearanceThemePayloadSchema,
  AppearanceThemeResponseSchema,
  BrowseAppearanceInputSchema,
} from '../../../server/api/appearance/inbound/dtos/appearance.dto';
import {
  DownloadSkillInputSchema,
  PublishSkillInputSchema,
  SearchSkillsInputSchema,
  SkillCatalogEntryOutputSchema,
} from '../../../server/api/skill-catalog/inbound/dtos/skill-catalog.dto';

const BrowseThemeResultSchema = z.object({
  ref: z.string(),
  name: z.string(),
  description: z.string(),
  tokens: z.record(z.string(), z.string()),
  editor: z.record(z.string(), z.unknown()).nullable(),
  preview: z.record(z.string(), z.unknown()).nullable(),
});

const BrowseIconResultSchema = z.object({
  ref: z.string(),
  name: z.string(),
  description: z.string(),
  definition: z.record(z.string(), z.unknown()),
  assets: z.record(z.string(), z.string()),
  fallback: z.record(z.string(), z.unknown()).nullable(),
});

const apiRouter = t.router({
  agencyCatalogRouter: t.router({
    browseAgencies: publicProcedure
      .input(BrowseAgencyCatalogInputSchema)
      .output(BrowseAgencyCatalogOutputSchema)
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    publishAgency: publicProcedure
      .input(PublishAgencyInputSchema)
      .output(AgencyCatalogEntryOutputSchema)
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    downloadAgency: publicProcedure
      .input(z.string())
      .output(AgencyCatalogEntryOutputSchema)
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
  }),
  skillCatalogRouter: t.router({
    searchSkills: publicProcedure
      .input(SearchSkillsInputSchema)
      .output(SkillCatalogEntryOutputSchema.array())
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    publishSkill: publicProcedure
      .input(PublishSkillInputSchema)
      .output(SkillCatalogEntryOutputSchema)
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    downloadSkill: publicProcedure
      .input(DownloadSkillInputSchema)
      .output(SkillCatalogEntryOutputSchema)
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
  }),
  appearanceRouter: t.router({
    publishTheme: publicProcedure
      .input(AppearanceThemePayloadSchema)
      .output(AppearanceThemeResponseSchema)
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    getTheme: publicProcedure
      .input(z.string())
      .output(AppearanceThemeResponseSchema)
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    publishIcon: publicProcedure
      .input(AppearanceIconPayloadSchema)
      .output(AppearanceIconResponseSchema)
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    getIcon: publicProcedure
      .input(z.string())
      .output(AppearanceIconResponseSchema)
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    browseThemes: publicProcedure
      .input(BrowseAppearanceInputSchema)
      .output(BrowseThemeResultSchema.array())
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    browseIcons: publicProcedure
      .input(BrowseAppearanceInputSchema)
      .output(BrowseIconResultSchema.array())
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
  }),
});

export type ApiRouter = typeof apiRouter;
