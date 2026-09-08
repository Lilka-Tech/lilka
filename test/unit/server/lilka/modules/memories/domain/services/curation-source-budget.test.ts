import 'reflect-metadata';
import { afterEach, beforeEach, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { CurationSourceAccessService } from '@/server/lilka/memories/domain/services/curation-source-access.service';

let db: DataSource;
beforeEach(async () => {
  db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
});
afterEach(async () => {
  if (db?.isInitialized) await db.destroy();
});

it('charges empty Chronicle reads against the task call budget', async () => {
  db.getRepository = (() => ({ findOne: async () => null, update: async () => ({ affected: 1 }) })) as any;
  const service = new CurationSourceAccessService(db, {} as any, {} as any);
  service.authorize = async () =>
    ({
      policy: HistoryPolicySchema.parse({ maxReadCalls: 1 }),
      batch: { id: 'batch', purpose: 'chronicle', sources: [{ localDate: '2026-09-07' }] },
      authority: { target: { type: 'user', id: 'owner' } },
    }) as any;
  expect(await service.readPreviousChronicle('task', '2026-09-07')).toEqual({ revision: 0, localDate: '2026-09-07', summary: '', nextOffset: null });
  await expect(service.readPreviousChronicle('task', '2026-09-07')).rejects.toThrow('budget exhausted');
});

it('rechecks project attribution after asynchronous budget reservation before returning private evidence', async () => {
  const reference = { id: 'source', hash: 'hash', kind: 'computer-history' };
  const source = { ...reference, state: 'available', projectId: 'project' };
  db.getRepository = (() => ({ findOneBy: async () => source })) as any;
  let app = 'allowed.app',
    checks = 0;
  const service = new CurationSourceAccessService(
    db,
    {
      readSource: async () => ({ source, content: { appId: 'allowed.app', text: 'Synthetic private evidence' }, screenshot: null }),
      setting: async () => ({ rules: [{ projectId: 'project', authorized: true, kind: 'app', value: app }] }),
    } as any,
    {} as any,
  );
  service.authorize = async () => {
    if (++checks === 3) app = 'revoked.app';
    return {
      policy: HistoryPolicySchema.parse({}),
      batch: { sources: [reference] },
      authority: { principalId: 'owner', target: { type: 'project', id: 'project' } },
    } as any;
  };
  await expect(service.read('task')).rejects.toThrow('before evidence delivery');
  expect(checks).toBe(3);
});

it('paginates full text, omits oversized images explicitly and checks authorization again before return', async () => {
  const reference = { id: 'source', hash: 'hash' };
  const source = { ...reference, state: 'available', kind: 'conversation' };
  const screenshot = { mimeType: 'image/png', data: 'a'.repeat(2 * 1024 * 1024 + 1) };
  let budgetReason: string | undefined;
  db.getRepository = (() => ({
    findOneBy: async () => source,
    update: async (_where: unknown, value: { errorCode: string }) => {
      budgetReason = value.errorCode;
      return { affected: 1 };
    },
  })) as any;
  const service = new CurationSourceAccessService(
    db,
    {
      readSource: async () => ({
        content: { text: 'x'.repeat(32_001), accessibilityAvailable: true, accessibilityTextLimitReached: true, screenshot },
        screenshot,
      }),
    } as any,
    {} as any,
  );
  let calls = 0;
  let revoke = false;
  service.authorize = async () => {
    calls++;
    if (revoke && calls % 2 === 0) throw new Error('revoked');
    return {
      policy: HistoryPolicySchema.parse({ maxReadCalls: 3 }),
      batch: { sources: [reference] },
      authority: { principalId: 'owner', target: { type: 'user', id: 'owner' } },
    } as any;
  };
  const first = await service.read('task');
  expect(first.evidence[0]?.content?.text).toHaveLength(16_000);
  expect(first.evidence[0]?.content?.accessibilityTextLimitReached).toBe(true);
  expect(first.evidence[0]?.content?.screenshot).toBeUndefined();
  expect(first.evidence[0]?.screenshot).toBeNull();
  expect(first.evidence[0]?.coverage.screenshot).toBe('omitted-size-budget');
  expect(first.nextOffset).toBe(0);
  expect(first.nextTextOffset).toBe(16_000);
  const second = await service.read('task', 0, 16_000);
  expect(second.nextTextOffset).toBe(32_000);
  expect(second.evidence[0]?.content?.accessibilityTextLimitReached).toBe(true);
  const last = await service.read('task', 0, 32_000);
  expect(last.evidence[0]?.content?.text).toBe('x');
  expect(last.evidence[0]?.content?.accessibilityTextLimitReached).toBe(true);
  expect(last.nextOffset).toBeNull();
  expect(last.nextTextOffset).toBeNull();
  await expect(service.read('task')).rejects.toThrow('budget exhausted');
  expect(budgetReason).toBe('CURATION_READ_BUDGET_EXHAUSTED');
  expect((await db.query('SELECT calls FROM history_curation_read_budget WHERE taskId = ?', ['task']))[0].calls).toBe(3);
  revoke = true;
  await expect(service.read('task')).rejects.toThrow('revoked');
});

it('limits previous Chronicle access to the batch scope and observed days', async () => {
  let query: any;
  db.getRepository = (() => ({
    findOne: async (input: unknown) => {
      query ??= input;
      return { revision: 3, summary: 's'.repeat(16_001) };
    },
  })) as any;
  const service = new CurationSourceAccessService(db, {} as any, {} as any);
  service.authorize = async () =>
    ({
      policy: HistoryPolicySchema.parse({}),
      batch: { purpose: 'chronicle', sources: [{ localDate: '2026-09-07' }] },
      authority: { target: { type: 'project', id: 'authorized-project' } },
    }) as any;
  await expect(service.readPreviousChronicle('task', '2026-09-06')).rejects.toThrow('outside');
  const first = await service.readPreviousChronicle('task', '2026-09-07');
  expect(query.where).toEqual({ scopeType: 'project', scopeId: 'authorized-project', localDate: '2026-09-07' });
  expect(first.revision).toBe(3);
  expect(first.summary).toHaveLength(16_000);
  expect(first.nextOffset).toBe(16_000);
  const last = await service.readPreviousChronicle('task', '2026-09-07', 16_000);
  expect(last.summary).toBe('s');
  expect(last.nextOffset).toBeNull();
});
