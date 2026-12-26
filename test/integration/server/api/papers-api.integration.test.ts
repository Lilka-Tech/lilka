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

describe('Platform API /v1/papers integration (SQLite persistence, seed & local write guard)', () => {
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

  it('seeds both initial papers idempotently into SQLite and serves them over HTTP', async () => {
    const listResponse = await fetch(`${baseUrl}/v1/papers`);
    expect(listResponse.status).toBe(200);
    const listPayload = (await listResponse.json()) as { papers: Array<{ slug: string; featured: boolean; benchmarkStatus: string | null }> };

    expect(listPayload.papers.map((item) => item.slug)).toEqual(['harness-como-multiplicador-de-modelos', 'processos-e-pessoas-na-era-da-ia']);
    expect(listPayload.papers[0]?.featured).toBe(true);
    expect(listPayload.papers[0]?.benchmarkStatus).toBe('pending');
    expect(listPayload.papers[1]?.benchmarkStatus).toBeNull();

    // Re-running seed must be idempotent and insert 0 rows
    expect(await seedService.seed()).toBe(0);

    const paper1Res = await fetch(`${baseUrl}/v1/papers/harness-como-multiplicador-de-modelos`);
    expect(paper1Res.status).toBe(200);
    const paper1 = ((await paper1Res.json()) as { paper: { title: string; benchmarks: { status: string; entries: unknown[] } } }).paper;
    expect(paper1.title).toContain('Harness como multiplicador de modelos');
    expect(paper1.benchmarks.status).toBe('pending');
    expect(paper1.benchmarks.entries.length).toBeGreaterThanOrEqual(3);

    const paper2Res = await fetch(`${baseUrl}/v1/papers/processos-e-pessoas-na-era-da-ia`);
    expect(paper2Res.status).toBe(200);
    const paper2 = ((await paper2Res.json()) as { paper: { title: string; bodyMarkdown: string; benchmarks: null } }).paper;
    expect(paper2.title).toContain('3 Ps');
    expect(paper2.bodyMarkdown).toContain('coragem');
    expect(paper2.bodyMarkdown).toContain('Separar velocidade de falta de conhecimento');
    expect(paper2.bodyMarkdown).toContain('Remover atrito não é preguiça');
    expect(paper2.benchmarks).toBeNull();
  });

  it('supports filtering by category/tag and local CRUD including benchmark updates without being overwritten by seed', async () => {
    const filteredRes = await fetch(`${baseUrl}/v1/papers?category=Perspectiva`);
    const filtered = (await filteredRes.json()) as { papers: Array<{ slug: string }> };
    expect(filtered.papers.map((item) => item.slug)).toEqual(['processos-e-pessoas-na-era-da-ia']);

    const createRes = await fetch(`${baseUrl}/v1/papers`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        slug: 'rascunho-local-bench',
        title: 'Rascunho de benchmark local',
        subtitle: 'Validando escrita e atualização de resultados no SQLite local.',
        summary: 'Testa ciclo completo de criação, PATCH de benchmarks e remoção.',
        category: 'Pesquisa',
        tags: ['Benchmarks'],
        authors: ['Lilka Research'],
        status: 'draft',
        bodyMarkdown: '## Protocolo\n\nConteúdo de teste para ciclo completo de persistência local.',
      }),
    });
    expect(createRes.status).toBe(201);

    // Public list hides drafts, local includeDrafts=true exposes them
    const publicList = (await (await fetch(`${baseUrl}/v1/papers`)).json()) as { papers: Array<{ slug: string }> };
    expect(publicList.papers.some((item) => item.slug === 'rascunho-local-bench')).toBe(false);
    const withDrafts = (await (await fetch(`${baseUrl}/v1/papers?includeDrafts=true`)).json()) as { papers: Array<{ slug: string }> };
    expect(withDrafts.papers.some((item) => item.slug === 'rascunho-local-bench')).toBe(true);

    // PATCH updates benchmarks cleanly
    const patchRes = await fetch(`${baseUrl}/v1/papers/rascunho-local-bench`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        status: 'published',
        benchmarks: {
          status: 'complete',
          headline: 'Resultados coletados',
          methodologyNote: 'Suite determinística k=3.',
          plannedSuites: ['Terminal-Bench 2.0'],
          metricsTracked: ['pass@1', 'USD'],
          entries: [{ model: 'Modelo Econômico', harness: 'Lilka Harness', suite: 'Terminal-Bench 2.0', score: '72%', costUsd: '$0.11' }],
        },
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = ((await patchRes.json()) as { paper: { benchmarkStatus: string; benchmarks: { entries: Array<{ score: string }> } } }).paper;
    expect(patched.benchmarkStatus).toBe('complete');
    expect(patched.benchmarks.entries[0]?.score).toBe('72%');

    const deleteRes = await fetch(`${baseUrl}/v1/papers/rascunho-local-bench`, { method: 'DELETE' });
    expect(deleteRes.status).toBe(200);
    expect((await fetch(`${baseUrl}/v1/papers/rascunho-local-bench`)).status).toBe(404);
  });

  it('blocks write endpoints and draft access when NODE_ENV is PRD', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = AppEnv.PRD;
    try {
      const postRes = await fetch(`${baseUrl}/v1/papers`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug: 'bloqueado-em-prd' }),
      });
      expect(postRes.status).toBe(403);

      const patchRes = await fetch(`${baseUrl}/v1/papers/harness-como-multiplicador-de-modelos`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Tentativa bloqueada' }),
      });
      expect(patchRes.status).toBe(403);

      const deleteRes = await fetch(`${baseUrl}/v1/papers/harness-como-multiplicador-de-modelos`, { method: 'DELETE' });
      expect(deleteRes.status).toBe(403);

      // Public GET continues working in PRD
      const getRes = await fetch(`${baseUrl}/v1/papers`);
      expect(getRes.status).toBe(200);
    } finally {
      process.env.NODE_ENV = previous;
    }
  });
});
