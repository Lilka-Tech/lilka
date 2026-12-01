import { expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { attachGuestLifecycle, markGuestProtection, readGuestProtection } from '@/client/lilka/electron/work-browser-guest-lifecycle';

test('SC09/SC31 main authority protects dirty audio and owned downloads and rejects foreign host/sender', () => {
  const session = new EventEmitter();
  const notifications: unknown[] = [];
  const host = { id: 1, isDestroyed: () => false, send: (_channel: string, payload: unknown) => notifications.push(payload) };
  const guest = Object.assign(new EventEmitter(), { id: 2, session, isDestroyed: () => false, isCurrentlyAudible: () => false });
  const foreign = { ...host, id: 3 };
  attachGuestLifecycle(guest as never, host as never);
  expect(readGuestProtection(host as never, 2)?.ready).toBe(false);
  expect(readGuestProtection(foreign as never, 2)).toBeNull();
  markGuestProtection({ ...guest } as never, 'ready'); // Forged object with same numeric ID has no authority.
  expect(readGuestProtection(host as never, 2)?.ready).toBe(false);
  markGuestProtection(guest as never, 'ready');
  markGuestProtection(guest as never, 'dirty');
  expect(readGuestProtection(host as never, 2)?.dirty).toBe(true);
  const item = new EventEmitter();
  session.emit('will-download', {}, item, guest);
  expect(readGuestProtection(host as never, 2)?.downloads).toBe(1);
  guest.emit('media-started-playing');
  expect(readGuestProtection(host as never, 2)?.audible).toBe(true);
  guest.emit('did-start-navigation', {}, 'http://localhost/new', false, true);
  expect(readGuestProtection(host as never, 2)).toMatchObject({ ready: false, dirty: false, downloads: 1 });
  item.emit('done');
  guest.emit('media-paused');
  expect(readGuestProtection(host as never, 2)).toMatchObject({ downloads: 0, audible: false });
  guest.emit('before-input-event', {}, { type: 'keyDown', key: 'a' });
  expect(readGuestProtection(host as never, 2)?.dirty).toBe(true);
  guest.emit('destroyed');
  expect(readGuestProtection(host as never, 2)).toBeNull();
  expect(notifications.length).toBeGreaterThan(3);
});

test('SC09 paused audio clears protection after delayed Chromium audibility decay', () => {
  const session = new EventEmitter(),
    notifications: any[] = [];
  const host = { id: 11, isDestroyed: () => false, send: (_name: string, value: unknown) => notifications.push(value) };
  let audible = true;
  const guest = Object.assign(new EventEmitter(), { id: 12, session, isDestroyed: () => false, isCurrentlyAudible: () => audible });
  attachGuestLifecycle(guest as never, host as never);
  guest.emit('media-started-playing');
  guest.emit('media-paused');
  expect(readGuestProtection(host as never, 12)?.audible).toBe(true);
  audible = false;
  guest.emit('audio-state-changed', { audible: false });
  expect(readGuestProtection(host as never, 12)?.audible).toBe(false);
  guest.emit('audio-state-changed', { audible: true });
  expect(readGuestProtection(host as never, 12)?.audible).toBe(true);
  expect(notifications.at(-1).audible).toBe(true);
  guest.emit('destroyed');
});
