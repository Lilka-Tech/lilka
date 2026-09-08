import { expect, it } from 'bun:test';
import { forgetMemPalaceWalEntries } from '@/server/lilka/memories/domain/services/mempalace-wal-forgetting';

it('selectively removes drawer audit history while preserving unrelated WAL bytes and idempotency', () => {
  const selected = 'drawer_wing_room_123';
  const other = '{ "operation": "add_drawer", "params": { "drawer_id": "drawer_other", "content_preview": "Other private evidence" } }';
  const records = ['add_drawer', 'update_drawer', 'delete_drawer'].map((operation) =>
    JSON.stringify({ operation, params: { drawer_id: selected, deleted_meta: { source_file: 'private-origin' }, content_preview: '[REDACTED 20 chars]' } }),
  );
  const result = forgetMemPalaceWalEntries([...records, other, ''].join('\n'), [selected]);
  expect(result.removed).toBe(3);
  expect(result.body).toBe(`${other}\n`);
  expect(result.body).not.toContain('private-origin');
  expect(forgetMemPalaceWalEntries(result.body, [selected])).toEqual({ body: result.body, removed: 0 });
});

it('refuses malformed logs, ambiguous relationships, unknown operations and oversized maintenance inputs', () => {
  const id = 'drawer_wing_room_123';
  expect(() => forgetMemPalaceWalEntries('{broken', [id])).toThrow('repair');
  expect(() => forgetMemPalaceWalEntries(JSON.stringify({ operation: 'future_delete', params: { drawer_id: id } }), [id])).toThrow('Unsupported');
  expect(() => forgetMemPalaceWalEntries(JSON.stringify({ operation: 'merge', params: { source_drawer: id } }), [id])).toThrow('Unresolved');
  const escapedReference = JSON.stringify({ operation: 'merge', params: { source_drawer: id } }).replace(id, '\\u0064rawer_wing_room_123');
  expect(() => forgetMemPalaceWalEntries(escapedReference, [id])).toThrow('Unresolved');
  expect(() => forgetMemPalaceWalEntries(' '.repeat(8 * 1024 * 1024 + 1), [id])).toThrow('budget');
  expect(() => forgetMemPalaceWalEntries('', ['../outside'])).toThrow('target');
});
