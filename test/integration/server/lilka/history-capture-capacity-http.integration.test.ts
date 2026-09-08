import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import { HistoryCaptureCredentialService } from '@/server/lilka/memories/domain/services/history-capture-credential.service';
import { HistoryStorageBusyError, HistoryStorageCapacityError } from '@/server/lilka/memories/domain/services/history-private-storage.service';
import { HistoryCaptureController } from '@/server/lilka/memories/inbound/history-capture.controller';

it('serializes authenticated quota refusal over Nest/Fastify HTTP without acknowledging private evidence', async () => {
  const token = 'a'.repeat(64),
    principalId = crypto.randomUUID();
  let calls = 0;
  let refusal: Error = new HistoryStorageCapacityError();
  const publish = async () => {
    calls++;
    throw refusal;
  };
  @Module({
    controllers: [HistoryCaptureController],
    providers: [
      { provide: HistoryService, useValue: { principal: async () => principalId, ingest: publish, ingestSegment: publish } },
      { provide: HistoryCaptureCredentialService, useValue: { token } },
    ],
  })
  class FixtureModule {}
  const app = await NestFactory.create<NestFastifyApplication>(FixtureModule, new FastifyAdapter(), { logger: false });
  try {
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    const event = {
      deviceId: crypto.randomUUID(),
      sessionId: crypto.randomUUID(),
      policyVersion: 1,
      sequence: 0,
      observedAt: new Date().toISOString(),
      localDate: '2026-09-08',
      appId: 'fixture',
      title: 'Private title',
      text: 'Private evidence',
      accessibilityAvailable: true,
    };
    for (const route of ['events', 'segments']) {
      const body = JSON.stringify(route === 'events' ? event : { events: [event] });
      const request = (extra: Record<string, string> = {}) =>
        fetch(`${base}/history-capture/${route}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-lilka-history-token': token, ...extra },
          body,
        });
      for (const [error, statusCode, code, message] of [
        [new HistoryStorageCapacityError(), 507, 'HISTORY_STORAGE_CAPACITY', 'History storage capacity exceeded; pending capture was not acknowledged'],
        [new HistoryStorageBusyError(), 503, 'HISTORY_STORAGE_BUSY', 'History storage is busy; pending capture was not acknowledged'],
      ] as const) {
        refusal = error;
        const response = await request();
        expect(response.status).toBe(statusCode);
        expect(await response.json()).toEqual({ statusCode, code, message });
      }
      const before = calls;
      for (const extra of [{ origin: 'null' }, { 'sec-fetch-site': 'same-origin' }, { 'x-lilka-history-token': 'invalid' }]) {
        const denied = await request(extra);
        expect(denied.status).toBe(401);
        await denied.arrayBuffer();
      }
      expect(calls).toBe(before);
    }
    expect(calls).toBe(4);
  } finally {
    await app.close();
  }
});
