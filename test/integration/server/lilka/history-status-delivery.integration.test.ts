import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { HistoryStatusOutbox } from '@/client/lilka/electron/history-status-outbox';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import { HISTORY_CAPTURE_STATUS_TABLE, listHistoryCaptureStatuses } from '@/server/lilka/memories/domain/services/history-capture-status';
import { HistoryCaptureController } from '@/server/lilka/memories/inbound/history-capture.controller';

it('delivers a durable diagnostic through HTTP and reconciles a lost receipt without duplication', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-status-delivery-'));
  const db = await new DataSource({
    type: 'sqlite',
    database: join(directory, 'test.sqlite'),
    entities: [HistorySettingEntity],
    synchronize: true,
  }).initialize();
  let server: ReturnType<typeof Bun.serve> | undefined;
  const host = process as NodeJS.Process & { resourcesPath?: string },
    previousResources = host.resourcesPath;
  try {
    if (process.env.LILKA_CHECKPOINT_NATIVE_BINARY) {
      await mkdir(join(directory, 'runtime/native'), { recursive: true });
      await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY, join(directory, 'runtime/native/harness-fs.node'));
      host.resourcesPath = directory;
    }
    await db.query(HISTORY_CAPTURE_STATUS_TABLE);
    const principalId = randomUUID(),
      deviceId = randomUUID(),
      token = 'a'.repeat(64);
    const setting = await db.getRepository(HistorySettingEntity).save({
      principalId,
      scopeId: principalId,
      scopeType: 'user',
      deviceId,
      version: 1,
      policy: HistoryPolicySchema.parse({ enabled: true }),
      rules: [],
      enabledAfter: new Date(),
    });
    const history = new HistoryService(db, {} as any, {} as any);
    history.principal = async () => principalId;
    const controller = new HistoryCaptureController(history, { token } as any);
    let loseReceipt = true;
    // Real socket and controller, but intentionally not a full Nest bootstrap.
    server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      async fetch(request) {
        if (request.method !== 'POST' || new URL(request.url).pathname !== '/history-capture/status') return new Response(null, { status: 404 });
        try {
          const result = await controller.status(
            request.headers.get('x-lilka-history-token') ?? undefined,
            await request.json(),
            request.headers.get('origin') ?? undefined,
            request.headers.get('sec-fetch-site') ?? undefined,
          );
          if (loseReceipt) {
            loseReceipt = false;
            return new Response(null, { status: 503 });
          }
          return Response.json(result);
        } catch {
          return new Response(null, { status: 403 });
        }
      },
    });
    const url = `http://127.0.0.1:${server.port}/history-capture/status`;
    const event = {
      id: randomUUID(),
      deviceId,
      sessionId: randomUUID(),
      policyVersion: 1,
      observedAt: new Date().toISOString(),
      state: 'permission-required' as const,
    };
    const send = async (value: typeof event) => {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-lilka-history-token': token },
        body: JSON.stringify(value),
      });
      return response.ok ? ((await response.json()) as { id: string }) : null;
    };
    const queue = new HistoryStatusOutbox(directory);
    await queue.stage(principalId, event);
    await queue.drain(principalId, deviceId, 1, send as any);
    expect(await listHistoryCaptureStatuses(db.manager, principalId)).toHaveLength(1);
    const pendingRoot = join(directory, 'computer-history', principalId, 'desktop-status-pending');
    expect(await readdir(pendingRoot)).toHaveLength(1);
    await new HistoryStatusOutbox(directory).drain(principalId, deviceId, 1, send as any);
    expect(await readdir(pendingRoot)).toEqual([]);
    const rows = await listHistoryCaptureStatuses(db.manager, principalId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(event.id);
    expect(rows[0]?.state).toBe('permission-required');
    await db.getRepository(HistorySettingEntity).update(setting.id, { version: 2 });
    expect(await send({ ...event, id: randomUUID() })).toBeNull();
    expect(await listHistoryCaptureStatuses(db.manager, principalId)).toHaveLength(1);
  } finally {
    if (previousResources === undefined) delete host.resourcesPath;
    else host.resourcesPath = previousResources;
    await server?.stop(true);
    await db.destroy();
    await rm(directory, { recursive: true, force: true });
  }
});
