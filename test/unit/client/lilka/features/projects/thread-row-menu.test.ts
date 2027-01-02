import { expect, it } from 'bun:test';
import { rowActionItems } from '@/client/lilka/features/chat/components/ChatSidebar/ChatSidebar';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

const row = (id: string, archived = false) => ({ id, kind: 'agent', targetId: `agent-${id}`, archived }) as ConversationListItemResponse;
it('provides the same complete menu for every thread', () => {
  const first = rowActionItems(row('open'), { canInspect: true, canManageAgent: true });
  const second = rowActionItems(row('closed'), { canInspect: true });
  expect(second).toEqual(first);
  expect(first.map((item) => item.action)).toEqual(['manage-agent', 'inspect', 'export-json', 'export-md', 'copy-id', 'share', 'rename', 'delete']);
});
it('keeps menu structure for archived threads and unavailable capabilities', () => {
  const items = rowActionItems({ ...row('archived', true), kind: 'agency', targetId: null } as ConversationListItemResponse, { canInspect: false });
  expect(items.map((item) => item.action)).toEqual(['manage-agent', 'inspect', 'export-json', 'export-md', 'copy-id', 'share', 'rename', 'delete']);
  expect(items[0].disabled).toBe(true);
  expect(items[1].disabled).toBe(true);
});
it('exposes settle or unsettle action only when canSettle is enabled', () => {
  const active = rowActionItems({ ...row('active'), settled: false }, { canInspect: true, canSettle: true });
  expect(active.map((item) => item.action)).toEqual(['manage-agent', 'inspect', 'export-json', 'export-md', 'copy-id', 'share', 'rename', 'settle', 'delete']);
  const settled = rowActionItems({ ...row('settled'), settled: true }, { canInspect: true, canSettle: true });
  expect(settled.map((item) => item.action)).toEqual([
    'manage-agent',
    'inspect',
    'export-json',
    'export-md',
    'copy-id',
    'share',
    'rename',
    'unsettle',
    'delete',
  ]);
});
