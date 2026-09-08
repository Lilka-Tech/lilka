import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import { initTRPC } from '@trpc/server';
import { fetchRequestHandler } from '@trpc/server/adapters/fetch';
import { HistoryRouter } from '@/server/lilka/memories/inbound/routers/history.router';

it('returns indistinguishable not-found responses for inaccessible curation journals', async () => {
  for (const reason of ['Curation batch not found', 'Project history requires local project ownership', 'History account changed']) {
    const handler = new HistoryRouter(
      {
        executionJournal: async () => {
          throw new BadRequestException(reason);
        },
      } as any,
      {} as any,
      {} as any,
      {} as any,
    );
    const trpc = initTRPC.create();
    const router = trpc.router({ journal: trpc.procedure.query(() => handler.executionJournal({ batchId: '00000000-0000-4000-8000-000000000000' })) });
    const response = await fetchRequestHandler({
      endpoint: '/trpc',
      req: new Request('http://localhost/trpc/journal'),
      router,
      createContext: async () => ({}),
    });
    expect(response.status).toBe(404);
    const body = await response.text();
    expect(body).toContain('Curation journal unavailable');
    expect(body).not.toContain(reason);
  }
});
