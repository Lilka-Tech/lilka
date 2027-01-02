import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { APP_FILTER } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { PaperSeedService } from '@/server/api/papers/outbound/seed/paper-seed.service';
import { PapersModule } from '@/server/api/papers/papers.module';
import { PublicApiExceptionFilter } from '@/server/api/shared/public-api-exception.filter';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';

describe('Platform API /v1/papers integration (bilingual SQLite persistence, seed & local write guard)', () => {
  let tempDir: string;
  let app: NestFastifyApplication;
  let baseUrl: string;
  let seedService: PaperSeedService;

  const savedNodeEnv = process.env.NODE_ENV;
  const savedDisableSeed = process.env.LILKA_DISABLE_PAPERS_SEED;

  beforeAll(async () => {
    delete process.env.LILKA_DISABLE_PAPERS_SEED;
    process.env.NODE_ENV = AppEnv.TEST;

    tempDir = await mkdtemp(path.join(tmpdir(), 'lilka-papers-api-'));
    const dbPath = path.join(tempDir, 'lilka-api.db');

    const moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'sqlite',
          database: dbPath,
          autoLoadEntities: true,
          synchronize: true,
        }),
        LoggerModule.forRoot({ pinoHttp: { level: 'silent' } }),
        PapersModule,
      ],
      providers: [{ provide: APP_FILTER, useClass: PublicApiExceptionFilter }],
    }).compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false });
    await app.init();
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}`;
    seedService = app.get(PaperSeedService);
  });

  afterAll(async () => {
    await app?.close();
    if (tempDir) await rm(tempDir, { recursive: true, force: true });
    if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedNodeEnv;
    if (savedDisableSeed === undefined) delete process.env.LILKA_DISABLE_PAPERS_SEED;
    else process.env.LILKA_DISABLE_PAPERS_SEED = savedDisableSeed;
  });

  it('seeds EN and PT-BR papers idempotently into SQLite and links alternateLocales', async () => {
    const enRes = await fetch(`${baseUrl}/v1/papers?locale=en`);
    expect(enRes.status).toBe(200);
    const enPayload = (await enRes.json()) as {
      papers: Array<{ slug: string; locale: string; featured: boolean; alternateLocales: Array<{ locale: string; slug: string }> }>;
    };
    expect(enPayload.papers.map((item) => item.slug)).toEqual(['harness-as-a-model-multiplier', 'processes-and-people-in-the-ai-era']);
    expect(enPayload.papers[0]?.alternateLocales).toEqual([{ locale: 'pt-BR', slug: 'harness-como-multiplicador-de-modelos' }]);

    const ptRes = await fetch(`${baseUrl}/v1/papers?locale=pt-BR`);
    expect(ptRes.status).toBe(200);
    const ptPayload = (await ptRes.json()) as {
      papers: Array<{ slug: string; locale: string; featured: boolean; alternateLocales: Array<{ locale: string; slug: string }> }>;
    };
    expect(ptPayload.papers.map((item) => item.slug)).toEqual(['harness-como-multiplicador-de-modelos', 'processos-e-pessoas-na-era-da-ia']);
    expect(ptPayload.papers[0]?.alternateLocales).toEqual([{ locale: 'en', slug: 'harness-as-a-model-multiplier' }]);

    // Re-running seed must be idempotent and insert 0 rows
    expect(await seedService.seed()).toBe(0);

    const enDetailRes = await fetch(`${baseUrl}/v1/papers/harness-as-a-model-multiplier`);
    expect(enDetailRes.status).toBe(200);
    const enDetail = (
      (await enDetailRes.json()) as {
        paper: { locale: string; title: string; alternateLocales: Array<{ locale: string; slug: string }>; benchmarks: { status: string } };
      }
    ).paper;
    expect(enDetail.locale).toBe('en');
    expect(enDetail.title).toContain('Harness as a model multiplier');
    expect(enDetail.benchmarks.status).toBe('pending');
    expect(enDetail.alternateLocales).toEqual([{ locale: 'pt-BR', slug: 'harness-como-multiplicador-de-modelos' }]);
  });

  it('supports filtering by locale/category and local CRUD without overwriting existing entries', async () => {
    const filteredRes = await fetch(`${baseUrl}/v1/papers?locale=pt-BR&category=Perspectiva`);
    const filtered = (await filteredRes.json()) as { papers: Array<{ slug: string }> };
    expect(filtered.papers.map((item) => item.slug)).toEqual(['processos-e-pessoas-na-era-da-ia']);

    const createRes = await fetch(`${baseUrl}/v1/papers`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        slug: 'rascunho-local-bench',
        locale: 'en',
        title: 'Local benchmark draft',
        subtitle: 'Validating local SQLite writes and updates.',
        summary: 'Tests create, benchmark PATCH, and delete lifecycle.',
        category: 'Research',
        tags: ['Benchmarks'],
        authors: ['Lilka Research'],
        status: 'draft',
        bodyMarkdown: '## Protocol\n\nTest content for full local persistence lifecycle.',
      }),
    });
    expect(createRes.status).toBe(201);

    const publicList = (await (await fetch(`${baseUrl}/v1/papers?locale=en`)).json()) as { papers: Array<{ slug: string }> };
    expect(publicList.papers.some((item) => item.slug === 'rascunho-local-bench')).toBe(false);
    const withDrafts = (await (await fetch(`${baseUrl}/v1/papers?locale=en&includeDrafts=true`)).json()) as { papers: Array<{ slug: string }> };
    expect(withDrafts.papers.some((item) => item.slug === 'rascunho-local-bench')).toBe(true);

    const patchRes = await fetch(`${baseUrl}/v1/papers/rascunho-local-bench`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        status: 'published',
        benchmarks: {
          status: 'complete',
          headline: 'Collected results',
          methodologyNote: 'Deterministic suite k=3.',
          plannedSuites: ['Terminal-Bench 2.0'],
          metricsTracked: ['pass@1', 'USD'],
          entries: [{ model: 'Economical model', harness: 'Lilka Harness', suite: 'Terminal-Bench 2.0', score: '72%', costUsd: '$0.11' }],
        },
      }),
    });
    expect(patchRes.status).toBe(200);

    const deleteRes = await fetch(`${baseUrl}/v1/papers/rascunho-local-bench`, { method: 'DELETE' });
    expect(deleteRes.status).toBe(200);
    expect((await fetch(`${baseUrl}/v1/papers/rascunho-local-bench`)).status).toBe(404);
  });

  it('blocks write endpoints when NODE_ENV is PRD while keeping GET open', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = AppEnv.PRD;
    try {
      const postRes = await fetch(`${baseUrl}/v1/papers`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug: 'bloqueado-em-prd' }),
      });
      expect(postRes.status).toBe(403);

      const getRes = await fetch(`${baseUrl}/v1/papers?locale=en`);
      expect(getRes.status).toBe(200);
    } finally {
      process.env.NODE_ENV = previous;
    }
  });
});
