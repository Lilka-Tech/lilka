import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  type CreatePaperInput,
  estimateReadingTimeMinutes,
  type PaperAlternateLocaleDto,
  type PaperDetailDto,
  type PaperSummaryDto,
  type UpdatePaperInput,
} from '../dtos/paper.commands';
import type { PaperEntity, PaperLocale } from '../entities/paper.entity';
import { PaperRepository } from '../repositories/paper.repository';

function toIsoString(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function buildAlternateLocalesMap(records: PaperEntity[], includeDrafts: boolean): Map<string, PaperAlternateLocaleDto[]> {
  const byKey = new Map<string, PaperAlternateLocaleDto[]>();
  for (const record of records) {
    if (!record.translationKey) continue;
    if (!includeDrafts && record.status !== 'published') continue;
    const list = byKey.get(record.translationKey) ?? [];
    list.push({ locale: record.locale, slug: record.slug });
    byKey.set(record.translationKey, list);
  }
  return byKey;
}

function resolveAlternates(entity: PaperEntity, byKey: Map<string, PaperAlternateLocaleDto[]>): PaperAlternateLocaleDto[] {
  if (!entity.translationKey) return [];
  return (byKey.get(entity.translationKey) ?? []).filter((entry) => entry.locale !== entity.locale);
}

function toPaperSummary(entity: PaperEntity, alternateLocales: PaperAlternateLocaleDto[]): PaperSummaryDto {
  return {
    id: entity.id,
    slug: entity.slug,
    locale: entity.locale ?? 'pt-BR',
    translationKey: entity.translationKey ?? null,
    alternateLocales,
    title: entity.title,
    subtitle: entity.subtitle,
    summary: entity.summary,
    category: entity.category,
    badge: entity.badge ?? null,
    tags: entity.tags ?? [],
    authors: entity.authors ?? [],
    status: entity.status,
    readingTimeMinutes: entity.readingTimeMinutes,
    featured: Boolean(entity.featured),
    hasBenchmarks: entity.benchmarks !== null && entity.benchmarks !== undefined,
    benchmarkStatus: entity.benchmarks?.status ?? null,
    publishedAt: toIsoString(entity.publishedAt),
    updatedAt: toIsoString(entity.updatedAt) ?? new Date(0).toISOString(),
  };
}

function toPaperDetail(entity: PaperEntity, alternateLocales: PaperAlternateLocaleDto[]): PaperDetailDto {
  return {
    ...toPaperSummary(entity, alternateLocales),
    bodyMarkdown: entity.bodyMarkdown,
    benchmarks: entity.benchmarks ?? null,
    createdAt: toIsoString(entity.createdAt) ?? new Date(0).toISOString(),
  };
}

function resolvePublishedAt(inputPublishedAt: string | null | undefined, status: PaperEntity['status'], fallback: Date | null): Date | null {
  if (inputPublishedAt !== undefined) {
    return inputPublishedAt ? new Date(inputPublishedAt) : null;
  }
  if (fallback) return fallback;
  return status === 'published' ? new Date() : null;
}

function resolveUpdatedReadingTime(existing: PaperEntity, input: UpdatePaperInput): number {
  if (input.readingTimeMinutes !== undefined) return input.readingTimeMinutes;
  if (input.bodyMarkdown !== undefined) return estimateReadingTimeMinutes(input.bodyMarkdown);
  return existing.readingTimeMinutes;
}

const DIRECT_PATCH_FIELDS = ['locale', 'title', 'subtitle', 'summary', 'category', 'tags', 'authors', 'status', 'bodyMarkdown', 'featured'] as const;

function applyPaperPatch(existing: PaperEntity, input: UpdatePaperInput): PaperEntity {
  const target = existing as unknown as Record<string, unknown>;
  for (const field of DIRECT_PATCH_FIELDS) {
    const value = input[field];
    if (value !== undefined) {
      target[field] = value;
    }
  }
  if (input.translationKey !== undefined) existing.translationKey = input.translationKey;
  if (input.badge !== undefined) existing.badge = input.badge;
  if (input.benchmarks !== undefined) existing.benchmarks = input.benchmarks;
  existing.readingTimeMinutes = resolveUpdatedReadingTime(existing, input);
  existing.publishedAt = resolvePublishedAt(input.publishedAt, existing.status, existing.publishedAt);
  return existing;
}

@Injectable()
export class PaperService {
  constructor(private readonly papers: PaperRepository) {}

  async listPapers(options: { includeDrafts: boolean; locale?: PaperLocale; category?: string; tag?: string }): Promise<PaperSummaryDto[]> {
    const records = await this.papers.list(options);
    const translationKeys = [...new Set(records.map((item) => item.translationKey).filter((key): key is string => Boolean(key)))];
    const siblings = translationKeys.length > 0 ? await this.papers.findByTranslationKeys(translationKeys) : [];
    const byKey = buildAlternateLocalesMap(siblings, options.includeDrafts);
    return records.map((record) => toPaperSummary(record, resolveAlternates(record, byKey)));
  }

  async getPaperBySlug(slug: string, options: { includeDrafts: boolean }): Promise<PaperDetailDto> {
    const record = await this.papers.findBySlug(slug);
    if (!record || (!options.includeDrafts && record.status !== 'published')) {
      throw new NotFoundException(`Paper '${slug}' not found`);
    }
    const siblings = record.translationKey ? await this.papers.findByTranslationKey(record.translationKey) : [];
    const byKey = buildAlternateLocalesMap(siblings, options.includeDrafts);
    return toPaperDetail(record, resolveAlternates(record, byKey));
  }

  async createPaper(input: CreatePaperInput): Promise<PaperDetailDto> {
    const existing = await this.papers.findBySlug(input.slug);
    if (existing) {
      throw new ConflictException(`Paper '${input.slug}' already exists`);
    }

    if (input.translationKey) {
      const siblings = await this.papers.findByTranslationKey(input.translationKey);
      if (siblings.some((sibling) => sibling.locale === input.locale)) {
        throw new ConflictException(`Paper translation '${input.translationKey}' for locale '${input.locale}' already exists`);
      }
    }

    const created = await this.papers.create({
      slug: input.slug,
      locale: input.locale,
      translationKey: input.translationKey ?? null,
      title: input.title,
      subtitle: input.subtitle,
      summary: input.summary,
      category: input.category,
      badge: input.badge ?? null,
      tags: input.tags,
      authors: input.authors,
      status: input.status,
      bodyMarkdown: input.bodyMarkdown,
      benchmarks: input.benchmarks ?? null,
      readingTimeMinutes: input.readingTimeMinutes ?? estimateReadingTimeMinutes(input.bodyMarkdown),
      featured: input.featured,
      publishedAt: resolvePublishedAt(input.publishedAt, input.status, null),
    });

    const siblings = created.translationKey ? await this.papers.findByTranslationKey(created.translationKey) : [];
    const byKey = buildAlternateLocalesMap(siblings, true);
    return toPaperDetail(created, resolveAlternates(created, byKey));
  }

  async updatePaper(slug: string, input: UpdatePaperInput): Promise<PaperDetailDto> {
    const existing = await this.papers.findBySlug(slug);
    if (!existing) {
      throw new NotFoundException(`Paper '${slug}' not found`);
    }

    const nextLocale = input.locale ?? existing.locale;
    const nextTranslationKey = input.translationKey !== undefined ? input.translationKey : existing.translationKey;
    if (nextTranslationKey) {
      const siblings = await this.papers.findByTranslationKey(nextTranslationKey);
      if (siblings.some((sibling) => sibling.slug !== existing.slug && sibling.locale === nextLocale)) {
        throw new ConflictException(`Paper translation '${nextTranslationKey}' for locale '${nextLocale}' already exists`);
      }
    }

    const saved = await this.papers.save(applyPaperPatch(existing, input));
    const siblings = saved.translationKey ? await this.papers.findByTranslationKey(saved.translationKey) : [];
    const byKey = buildAlternateLocalesMap(siblings, true);
    return toPaperDetail(saved, resolveAlternates(saved, byKey));
  }

  async deletePaper(slug: string): Promise<{ deleted: true; slug: string }> {
    const deleted = await this.papers.deleteBySlug(slug);
    if (!deleted) {
      throw new NotFoundException(`Paper '${slug}' not found`);
    }
    return { deleted: true, slug };
  }
}
