import { expect, test } from 'bun:test';
import { guestProtectionReason, residentGuestIds } from '@/client/lilka/features/projects/views/browser/workBrowserGuestBudget';

const clean = { ready: true, dirty: false, audible: false, downloads: 0 };
test('SC09 active first restore never boots historical guests, clean LRU is capped at three', () => {
  const ids = new Set(['a', 'b', 'c', 'd', 'e']);
  const status = new Map([...ids].map((id) => [id, clean]));
  expect(residentGuestIds([], 'd', ids, status)).toEqual(['d']);
  expect(residentGuestIds(['a', 'b', 'c'], 'd', ids, status)).toEqual(['b', 'c', 'd']);
  expect(residentGuestIds(['a', 'b', 'c'], 'a', ids, status)).toEqual(['b', 'c', 'a']);
});
test('SC31 dirty, download, audible and unknown exceptions remain explicit until resolved', () => {
  const ids = new Set(['dirty', 'download', 'audio', 'unknown', 'a', 'b', 'c', 'd']);
  const status = new Map([...ids].map((id) => [id, clean]));
  status.set('dirty', { ...clean, dirty: true });
  status.set('download', { ...clean, downloads: 1 });
  status.set('audio', { ...clean, audible: true });
  status.delete('unknown');
  const resident = residentGuestIds(
    [...ids].filter((id) => id !== 'd'),
    'd',
    ids,
    status,
  );
  expect(resident).toEqual(['dirty', 'download', 'audio', 'unknown', 'b', 'c', 'd']);
  expect(guestProtectionReason(status.get('dirty'))).toBe('unsaved-form');
  expect(guestProtectionReason(status.get('download'))).toBe('download');
  expect(guestProtectionReason(status.get('audio'))).toBe('audio');
  expect(guestProtectionReason(undefined)).toBe('loading-or-unknown');
  status.set('download', clean);
  status.set('audio', clean);
  status.set('unknown', clean);
  expect(residentGuestIds(resident, 'd', ids, status)).toEqual(['dirty', 'b', 'c', 'd']);
});
