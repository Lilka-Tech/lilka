import { expect, it } from 'bun:test';
import { GuideRouter } from '@/server/lilka/guides/inbound/guide.router';
it('returns readable protected workspace content without exposing it as editable managed content', async () => {
  const guide = { id: 'guide', projectId: 'project', sourceType: 'workspace-file', sourcePath: 'AGENTS.md', isProtected: true, createdAt: new Date(), updatedAt: new Date() };
  const router = new GuideRouter({ list: async () => [guide], content: async () => '# Project rules\nKeep the chat central.', history: async () => [] } as any, {} as any);
  const result = await router.listGuides({ projectId: 'project' });
  expect(result[0]?.resolvedContent).toContain('Keep the chat central.');
  expect(result[0]?.managedContent).toBeNull();
  expect(result[0]?.available).toBe(true);
});
it('marks missing guide content unavailable and avoids stale body readback', async () => {
  const guide = { id: 'guide', projectId: 'project', sourceType: 'workspace-file', isProtected: true, createdAt: new Date(), updatedAt: new Date() };
  const router = new GuideRouter({ list: async () => [guide], content: async () => { throw new Error('missing fixture source'); }, history: async () => [] } as any, {} as any);
  const result = await router.listGuides({ projectId: 'project' });
  expect(result[0]?.resolvedContent).toBeNull();
  expect(result[0]?.available).toBe(false);
});
