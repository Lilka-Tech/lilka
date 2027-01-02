import { z } from 'zod';
import type { PaperBenchmarksBlock, PaperLocale, PaperStatus } from '../entities/paper.entity';

export const PAPER_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const PaperSlugSchema = z
  .string()
  .trim()
  .min(3)
  .max(140)
  .regex(PAPER_SLUG_PATTERN, 'Slug must contain lowercase letters, numbers, and single hyphens only.');

export const PaperLocaleSchema = z.enum(['en', 'pt-BR']);

export const PaperStatusSchema = z.enum(['draft', 'published']);

export const PaperBenchmarkEntrySchema = z.object({
  model: z.string().trim().min(1).max(120),
  harness: z.string().trim().min(1).max(120),
  suite: z.string().trim().min(1).max(120),
  score: z.string().trim().min(1).max(80),
  costUsd: z.string().trim().max(60).optional(),
  latency: z.string().trim().max(60).optional(),
  tokens: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(300).optional(),
});

export const PaperBenchmarksBlockSchema = z.object({
  status: z.enum(['pending', 'partial', 'complete']),
  headline: z.string().trim().min(1).max(200),
  methodologyNote: z.string().trim().min(1).max(2000),
  plannedSuites: z.array(z.string().trim().min(1).max(120)).max(20),
  metricsTracked: z.array(z.string().trim().min(1).max(120)).max(20),
  entries: z.array(PaperBenchmarkEntrySchema).max(200),
  updatedAt: z.string().datetime({ offset: true }).optional(),
});

export const CreatePaperInputSchema = z.object({
  slug: PaperSlugSchema,
  locale: PaperLocaleSchema.default('pt-BR'),
  translationKey: PaperSlugSchema.nullable().optional(),
  title: z.string().trim().min(3).max(200),
  subtitle: z.string().trim().min(3).max(600),
  summary: z.string().trim().min(10).max(1200),
  category: z.string().trim().min(2).max(64),
  badge: z.string().trim().min(1).max(80).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(48)).min(1).max(12),
  authors: z.array(z.string().trim().min(1).max(80)).min(1).max(12),
  status: PaperStatusSchema.default('published'),
  bodyMarkdown: z.string().trim().min(20).max(200_000),
  benchmarks: PaperBenchmarksBlockSchema.nullable().optional(),
  readingTimeMinutes: z.number().int().min(1).max(180).optional(),
  featured: z.boolean().default(false),
  publishedAt: z.string().datetime({ offset: true }).nullable().optional(),
});

export const UpdatePaperInputSchema = z
  .object({
    locale: PaperLocaleSchema.optional(),
    translationKey: PaperSlugSchema.nullable().optional(),
    title: z.string().trim().min(3).max(200).optional(),
    subtitle: z.string().trim().min(3).max(600).optional(),
    summary: z.string().trim().min(10).max(1200).optional(),
    category: z.string().trim().min(2).max(64).optional(),
    badge: z.string().trim().min(1).max(80).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(48)).min(1).max(12).optional(),
    authors: z.array(z.string().trim().min(1).max(80)).min(1).max(12).optional(),
    status: PaperStatusSchema.optional(),
    bodyMarkdown: z.string().trim().min(20).max(200_000).optional(),
    benchmarks: PaperBenchmarksBlockSchema.nullable().optional(),
    readingTimeMinutes: z.number().int().min(1).max(180).optional(),
    featured: z.boolean().optional(),
    publishedAt: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one field must be provided to update a paper.');

export const ListPapersQuerySchema = z.object({
  locale: PaperLocaleSchema.optional(),
  category: z.string().trim().min(1).max(64).optional(),
  tag: z.string().trim().min(1).max(48).optional(),
  includeDrafts: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

export type CreatePaperInput = z.infer<typeof CreatePaperInputSchema>;
export type UpdatePaperInput = z.infer<typeof UpdatePaperInputSchema>;
export type ListPapersQuery = z.infer<typeof ListPapersQuerySchema>;

export interface PaperAlternateLocaleDto {
  locale: PaperLocale;
  slug: string;
}

export interface PaperSummaryDto {
  id: string;
  slug: string;
  locale: PaperLocale;
  translationKey: string | null;
  alternateLocales: PaperAlternateLocaleDto[];
  title: string;
  subtitle: string;
  summary: string;
  category: string;
  badge: string | null;
  tags: string[];
  authors: string[];
  status: PaperStatus;
  readingTimeMinutes: number;
  featured: boolean;
  hasBenchmarks: boolean;
  benchmarkStatus: PaperBenchmarksBlock['status'] | null;
  publishedAt: string | null;
  updatedAt: string;
}

export interface PaperDetailDto extends PaperSummaryDto {
  bodyMarkdown: string;
  benchmarks: PaperBenchmarksBlock | null;
  createdAt: string;
}

export function estimateReadingTimeMinutes(markdown: string): number {
  const plainText = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/[#>*_\-[\]()|]/g, ' ')
    .trim();
  if (!plainText) return 1;
  const words = plainText.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}
