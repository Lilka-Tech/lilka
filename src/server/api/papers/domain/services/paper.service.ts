import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { type CreatePaperInput, estimateReadingTimeMinutes, type PaperDetailDto, type PaperSummaryDto, type UpdatePaperInput } from '../dtos/paper.commands';
import type { PaperEntity } from '../entities/paper.entity';
import { PaperRepository } from '../repositories/paper.repository';

function toIsoString(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toPaperSummary(entity: PaperEntity): PaperSummaryDto {
  return {
    id: entity.id,
    slug: entity.slug,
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

function toPaperDetail(entity: PaperEntity): PaperDetailDto {
  return {
    ...toPaperSummary(entity),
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

const DIRECT_PATCH_FIELDS = ['title', 'subtitle', 'summary', 'category', 'tags', 'authors', 'status', 'bodyMarkdown', 'featured'] as const;

function applyPaperPatch(existing: PaperEntity, input: UpdatePaperInput): PaperEntity {
  const target = existing as unknown as Record<string, unknown>;
  for (const field of DIRECT_PATCH_FIELDS) {
    const value = input[field];
    if (value !== undefined) {
      target[field] = value;
    }
  }
  if (input.badge !== undefined) existing.badge = input.badge;
  if (input.benchmarks !== undefined) existing.benchmarks = input.benchmarks;
  existing.readingTimeMinutes = resolveUpdatedReadingTime(existing, input);
  existing.publishedAt = resolvePublishedAt(input.publishedAt, existing.status, existing.publishedAt);
  return existing;
}

@Injectable()
export class PaperService {
  constructor(private readonly papers: PaperRepository) {}

  async listPapers(options: { includeDrafts: boolean; category?: string; tag?: string }): Promise<PaperSummaryDto[]> {
    const records = await this.papers.list(options);
    return records.map(toPaperSummary);
  }

  async getPaperBySlug(slug: string, options: { includeDrafts: boolean }): Promise<PaperDetailDto> {
    const record = await this.papers.findBySlug(slug);
    if (!record || (!options.includeDrafts && record.status !== 'published')) {
      throw new NotFoundException(`Paper '${slug}' not found`);
    }
    return toPaperDetail(record);
  }

  async createPaper(input: CreatePaperInput): Promise<PaperDetailDto> {
    const existing = await this.papers.findBySlug(input.slug);
    if (existing) {
      throw new ConflictException(`Paper '${input.slug}' already exists`);
    }

    const created = await this.papers.create({
      slug: input.slug,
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

    return toPaperDetail(created);
  }

  async updatePaper(slug: string, input: UpdatePaperInput): Promise<PaperDetailDto> {
    const existing = await this.papers.findBySlug(slug);
    if (!existing) {
      throw new NotFoundException(`Paper '${slug}' not found`);
    }

    const saved = await this.papers.save(applyPaperPatch(existing, input));
    return toPaperDetail(saved);
  }

  async deletePaper(slug: string): Promise<{ deleted: true; slug: string }> {
    const deleted = await this.papers.deleteBySlug(slug);
    if (!deleted) {
      throw new NotFoundException(`Paper '${slug}' not found`);
    }
    return { deleted: true, slug };
  }
}
