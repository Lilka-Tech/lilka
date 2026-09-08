import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { HttpException } from '@nestjs/common';
import { HistoryStorageBusyError, HistoryStorageCapacityError } from '@/server/lilka/memories/domain/services/history-private-storage.service';
import { HistoryCaptureController } from '@/server/lilka/memories/inbound/history-capture.controller';

it('accepts native credentials but rejects missing, malformed and browser-origin requests before data access', async () => {
  const setting = mock(async () => ({ policy: { enabled: false } }));
  const token = 'a'.repeat(64);
  const controller = new HistoryCaptureController({ setting } as any, { token } as any);
  await expect(controller.configuration()).rejects.toThrow('Unauthorized');
  await expect(controller.configuration(['bad'] as any)).rejects.toThrow('Unauthorized');
  await expect(controller.configuration('b'.repeat(64))).rejects.toThrow('Unauthorized');
  await expect(controller.configuration(token, 'http://localhost:5173')).rejects.toThrow('Unauthorized');
  await expect(controller.configuration(token, undefined, 'same-origin')).rejects.toThrow('Unauthorized');
  await expect(controller.ingest(token, {}, 'null')).rejects.toThrow('Unauthorized');
  await expect(controller.ingestSegment(token, {}, 'null')).rejects.toThrow('Unauthorized');
  expect(setting).not.toHaveBeenCalled();
  expect(await controller.configuration(token)).toEqual({ policy: { enabled: false } });
  expect(setting).toHaveBeenCalledTimes(1);
});

it('maps only typed capacity failures to a private-content-free 507 for both publication routes', async () => {
  const token = 'a'.repeat(64),
    principalId = crypto.randomUUID();
  let failure: Error = new HistoryStorageCapacityError();
  const publish = mock(async () => {
    throw failure;
  });
  const controller = new HistoryCaptureController({ principal: async () => principalId, ingest: publish, ingestSegment: publish } as any, { token } as any);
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
  for (const operation of [() => controller.ingest(token, event), () => controller.ingestSegment(token, { events: [event] })]) {
    const error = await operation().then(
      () => null,
      (reason) => reason,
    );
    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(507);
    expect(error.getResponse()).toEqual({
      statusCode: 507,
      code: 'HISTORY_STORAGE_CAPACITY',
      message: 'History storage capacity exceeded; pending capture was not acknowledged',
    });
  }
  failure = new HistoryStorageBusyError();
  const busy = await controller.ingestSegment(token, {}).catch((error) => error);
  expect(busy.getStatus()).toBe(503);
  expect(busy.getResponse()).toEqual({
    statusCode: 503,
    code: 'HISTORY_STORAGE_BUSY',
    message: 'History storage is busy; pending capture was not acknowledged',
  });
  failure = new Error('Private history storage budget exceeded');
  expect(await controller.ingestSegment(token, {}).catch((error) => error)).toBe(failure);
  const calls = publish.mock.calls.length;
  await expect(controller.ingestSegment(token, {}, 'null')).rejects.toThrow('Unauthorized');
  expect(publish.mock.calls.length).toBe(calls);
});
