import { describe, expect, it } from 'bun:test';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { CreatePaperInputSchema, estimateReadingTimeMinutes, UpdatePaperInputSchema } from '@/server/api/papers/domain/dtos/paper.commands';
import type { PaperEntity } from '@/server/api/papers/domain/entities/paper.entity';
import { type ListPapersFilter, type NewPaperRecord, PaperRepository } from '@/server/api/papers/domain/repositories/paper.repository';
import { PaperService } from '@/server/api/papers/domain/services/paper.service';

class InMemoryPaperRepository extends PaperRepository {
  private readonly rows = new Map<string, PaperEntity>();
  private counter = 0;

  async list(filter: ListPapersFilter): Promise<PaperEntity[]> {
    return [...this.rows.values()]
      .filter((row) => (filter.includeDrafts ? true : row.status === 'published'))
      .filter((row) => (filter.locale ? row.locale === filter.locale : true))
      .filter((row) => (filter.category ? row.category === filter.category : true))
      .filter((row) => (filter.tag ? row.tags.some((candidate) => candidate.toLowerCase() === filter.tag?.toLowerCase()) : true))
      .sort((a, b) => Number(b.featured) - Number(a.featured) || (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0));
  }

  async findBySlug(slug: string): Promise<PaperEntity | null> {
    return this.rows.get(slug) ?? null;
  }

  async findByTranslationKey(translationKey: string): Promise<PaperEntity[]> {
    return [...this.rows.values()].filter((row) => row.translationKey === translationKey);
  }

  async findByTranslationKeys(translationKeys: string[]): Promise<PaperEntity[]> {
    const keySet = new Set(translationKeys);
    return [...this.rows.values()].filter((row) => row.translationKey && keySet.has(row.translationKey));
  }

  async create(record: NewPaperRecord): Promise<PaperEntity> {
    const now = new Date();
    const entity: PaperEntity = {
      ...record,
      id: `paper-${++this.counter}`,
      createdAt: now,
      updatedAt: now,
    };
    this.rows.set(entity.slug, entity);
    return entity;
  }

  async save(entity: PaperEntity): Promise<PaperEntity> {
    entity.updatedAt = new Date();
    this.rows.set(entity.slug, entity);
    return entity;
  }

  async deleteBySlug(slug: string): Promise<boolean> {
    return this.rows.delete(slug);
  }
}

function makeInput(overrides: Partial<ReturnType<typeof CreatePaperInputSchema.parse>> = {}) {
  return CreatePaperInputSchema.parse({
    slug: 'meu-paper-teste',
    locale: 'pt-BR',
    translationKey: null,
    title: 'Paper de engenharia de harness',
    subtitle: 'Subtítulo objetivo sobre regras determinísticas no runtime.',
    summary: 'Resumo conciso da tese principal com evidências verificáveis.',
    category: 'Pesquisa',
    tags: ['Harness', 'Testes'],
    authors: ['Lilka Research'],
    status: 'published',
    bodyMarkdown: '## Intro\n\nTexto detalhado sobre como transformar processo em regra executável no projeto.',
    featured: false,
    ...overrides,
  });
}

describe('PaperService and domain schemas', () => {
  it('estimates reading time from markdown text with minimum 1 minute', () => {
    expect(estimateReadingTimeMinutes('curto')).toBe(1);
    const words450 = Array.from({ length: 450 }, () => 'palavra').join(' ');
    expect(estimateReadingTimeMinutes(`## Título\n\n${words450}`)).toBe(3);
  });

  it('validates slug format and rejects empty PATCH payloads', () => {
    expect(CreatePaperInputSchema.safeParse({ ...makeInput(), slug: 'Slug Invalido!' }).success).toBe(false);
    expect(UpdatePaperInputSchema.safeParse({}).success).toBe(false);
  });

  it('creates, filters by locale, links alternateLocales, updates benchmarks, and deletes papers', async () => {
    const service = new PaperService(new InMemoryPaperRepository());

    const publishedPt = await service.createPaper(makeInput({ slug: 'paper-publico-pt', locale: 'pt-BR', translationKey: 'shared-paper', featured: true }));
    await service.createPaper(makeInput({ slug: 'paper-publico-en', locale: 'en', translationKey: 'shared-paper', category: 'Research', featured: true }));
    await service.createPaper(makeInput({ slug: 'paper-rascunho-en', locale: 'en', translationKey: null, status: 'draft', category: 'Perspective' }));

    expect(publishedPt.hasBenchmarks).toBe(false);
    expect(await service.listPapers({ includeDrafts: false, locale: 'en' })).toHaveLength(1);
    expect(await service.listPapers({ includeDrafts: false, locale: 'pt-BR' })).toHaveLength(1);
    expect(await service.listPapers({ includeDrafts: true, locale: 'en' })).toHaveLength(2);

    const enList = await service.listPapers({ includeDrafts: false, locale: 'en' });
    expect(enList[0]?.alternateLocales).toEqual([{ locale: 'pt-BR', slug: 'paper-publico-pt' }]);

    await expect(service.createPaper(makeInput({ slug: 'duplicado-en', locale: 'en', translationKey: 'shared-paper' }))).rejects.toBeInstanceOf(
      ConflictException,
    );

    await expect(service.getPaperBySlug('paper-rascunho-en', { includeDrafts: false })).rejects.toBeInstanceOf(NotFoundException);
    const draftDetail = await service.getPaperBySlug('paper-rascunho-en', { includeDrafts: true });
    expect(draftDetail.status).toBe('draft');

    await expect(service.createPaper(makeInput({ slug: 'paper-publico-pt' }))).rejects.toBeInstanceOf(ConflictException);

    const updated = await service.updatePaper('paper-publico-pt', {
      badge: 'Resultados consolidados',
      benchmarks: {
        status: 'complete',
        headline: 'Resultados v1',
        methodologyNote: '3 repetições em containers limpos.',
        plannedSuites: ['SWE-bench Verified'],
        metricsTracked: ['pass@1', 'USD'],
        entries: [{ model: 'Modelo Econômico', harness: 'Lilka Harness', suite: 'SWE-bench Verified', score: '68.0%', costUsd: '$0.14' }],
      },
    });
    expect(updated.hasBenchmarks).toBe(true);
    expect(updated.benchmarkStatus).toBe('complete');
    expect(updated.benchmarks?.entries).toHaveLength(1);
    expect(updated.alternateLocales).toEqual([{ locale: 'en', slug: 'paper-publico-en' }]);

    expect(await service.deletePaper('paper-publico-pt')).toEqual({ deleted: true, slug: 'paper-publico-pt' });
    await expect(service.deletePaper('paper-publico-pt')).rejects.toBeInstanceOf(NotFoundException);
  });
});
