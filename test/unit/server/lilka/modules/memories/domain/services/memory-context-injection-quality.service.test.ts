import { describe, expect, it, mock } from 'bun:test';
import { MEMORY_INJECTION_TUNING, MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';

const text = (payload: unknown) => [{ type: 'text', text: JSON.stringify(payload) }];

function serviceWith(handler: (input: any) => unknown, findOne: () => unknown = () => ({ id: 'project-1', localFolderPath: '/tmp/project' })) {
  const callTool = mock(async (input: any) => handler(input));
  const service = new MemoryContextService({ hasStore: async () => true, callTool } as any, { findOne: async () => findOne() } as any);
  return { service, callTool };
}

describe('MemoryContextService — injection quality', () => {
  describe('Task 4: query re-ranking / expansion', () => {
    it('re-ranks discrete query hits by term overlap before truncating to the limit', async () => {
      const hits = [
        { id: 'r1', path: 'notes/misc', title: 'Misc', snippet: 'random unrelated note about lunch' },
        { id: 'r2', path: 'rules/auth', title: 'Auth', snippet: 'authentication token rotation policy for the gateway' },
        { id: 'r3', path: 'rules/cache', title: 'Cache', snippet: 'caching layer with occasional token usage' },
      ];
      const { service } = serviceWith((input) => (input.name === 'memory_query' ? text({ hits }) : text({ pages: [] })));

      const result = await service.build({ projectId: 'project-1', query: 'authentication token gateway' });
      const content = result.projectMemory?.entries[0]?.content ?? '';

      // Best-overlap entry ranks first; unrelated entry ranks last.
      const authIndex = content.indexOf('rotation policy');
      const cacheIndex = content.indexOf('caching layer');
      const miscIndex = content.indexOf('random unrelated');
      expect(authIndex).toBeGreaterThanOrEqual(0);
      expect(authIndex).toBeLessThan(cacheIndex);
      expect(cacheIndex).toBeLessThan(miscIndex);
    });

    it('requests an over-fetch candidate set and keeps at most relevantLimit entries', async () => {
      const hits = Array.from({ length: 20 }, (_, i) => ({ id: `r${i}`, title: `T${i}`, snippet: `token entry number ${i}` }));
      const { service, callTool } = serviceWith((input) => (input.name === 'memory_query' ? text({ hits }) : text({ pages: [] })));

      const result = await service.build({ projectId: 'project-1', query: 'token' });
      const queryCall = callTool.mock.calls.map((c: any[]) => c[0]).find((c: any) => c.name === 'memory_query');
      expect(queryCall.args.limit).toBe(MEMORY_INJECTION_TUNING.relevantCandidateLimit);

      const lines = (result.projectMemory?.entries[0]?.content ?? '').split('\n').filter(Boolean);
      expect(lines.length).toBeLessThanOrEqual(MEMORY_INJECTION_TUNING.relevantLimit);
    });

    it('degrades gracefully for an opaque query blob (no discrete entries)', async () => {
      const { service } = serviceWith((input) =>
        input.name === 'memory_query' ? [{ type: 'text', text: 'plain opaque blob about tokens' }] : text({ pages: [] }),
      );
      const result = await service.build({ projectId: 'project-1', query: 'tokens' });
      expect(result.projectMemory?.entries[0]?.content).toBe('plain opaque blob about tokens');
    });
  });

  describe('Task 5: briefing ranked by importance, not only recency', () => {
    it('promotes durable rules/decisions above transient logs', async () => {
      const pages = [
        { id: 'p1', title: 'Log', snippet: 'temporary debug log entry from yesterday' },
        { id: 'p2', title: 'Rule', snippet: 'You must always use parameterized queries; this is a required convention' },
      ];
      const { service } = serviceWith((input) => (input.name === 'memory_briefing' ? text({ pages }) : text({ hits: [] })));

      const result = await service.build({ projectId: 'project-1', query: '' });
      const content = result.projectMemory?.profile?.content ?? '';
      expect(content.indexOf('parameterized queries')).toBeLessThan(content.indexOf('temporary debug log'));
    });

    it('over-fetches briefing candidate pages from the provider', async () => {
      const { service, callTool } = serviceWith((input) =>
        input.name === 'memory_briefing' ? text({ pages: [{ title: 'x', snippet: 'a rule that must hold' }] }) : text({ hits: [] }),
      );
      await service.build({ projectId: 'project-1', query: '' });
      const briefingCall = callTool.mock.calls.map((c: any[]) => c[0]).find((c: any) => c.name === 'memory_briefing');
      expect(briefingCall.args.recent_pages_limit).toBe(MEMORY_INJECTION_TUNING.briefingCandidatePages);
    });

    it('keeps an opaque briefing blob as-is', async () => {
      const { service } = serviceWith((input) => (input.name === 'memory_briefing' ? [{ type: 'text', text: 'opaque briefing summary' }] : text({ hits: [] })));
      const result = await service.build({ projectId: 'project-1', query: '' });
      expect(result.projectMemory?.profile?.content).toBe('opaque briefing summary');
    });
  });

  describe('Task 6: per-scope truncation budget', () => {
    it('bounds user and project briefings independently so neither evicts the other', async () => {
      const big = 'x'.repeat(50_000);
      const { service } = serviceWith((input) => (input.name === 'memory_briefing' ? [{ type: 'text', text: big }] : text({ hits: [] })));
      const result = await service.build({ userProfileId: 'user-1', projectId: 'project-1', query: '' });

      expect(result.userMemory?.profile?.content.length).toBe(MEMORY_INJECTION_TUNING.budget.userBriefingChars);
      expect(result.projectMemory?.profile?.content.length).toBe(MEMORY_INJECTION_TUNING.budget.projectBriefingChars);
      // Both scopes present and each independently bounded — no cross-scope eviction.
      expect(result.userMemory?.profile?.content.length).toBeGreaterThan(0);
      expect(result.projectMemory?.profile?.content.length).toBeGreaterThan(0);
    });

    it('bounds relevant entries within the relevant budget', async () => {
      const hits = [{ id: 'r1', title: 'T', snippet: 'token '.repeat(20_000) }];
      const { service } = serviceWith((input) => (input.name === 'memory_query' ? text({ hits }) : text({ pages: [] })));
      const result = await service.build({ projectId: 'project-1', query: 'token' });
      expect(result.projectMemory?.entries[0]?.content.length ?? 0).toBeLessThanOrEqual(MEMORY_INJECTION_TUNING.budget.projectRelevantChars);
    });
  });

  describe('Task 7: degradation observability', () => {
    it('emits a degradation warning on the bundle when a scope fails, without blocking the other scope', async () => {
      const service = new MemoryContextService(
        {
          hasStore: async () => true,
          callTool: async (input: any) => {
            if (input.scope.id === 'user-1') throw new Error('user store degraded');
            return input.name === 'memory_briefing' ? text({ pages: [{ title: 'ok', snippet: 'a rule that must hold' }] }) : text({ hits: [] });
          },
        } as any,
        { findOne: async () => ({ id: 'project-1', localFolderPath: '/tmp/project' }) } as any,
      );

      const result = await service.build({ userProfileId: 'user-1', projectId: 'project-1', query: '' });

      expect(result.warnings).toEqual([{ scopeType: 'user', scopeId: 'user-1', reason: 'user store degraded' }]);
      expect(result.userMemory).toBeUndefined();
      // Project scope still loaded despite the user-scope failure.
      expect(result.projectMemory?.profile?.content).toContain('a rule that must hold');
      expect(result.projectMemory?.degraded).toBeUndefined();
    });

    it('omits warnings entirely on the happy path', async () => {
      const { service } = serviceWith((input) =>
        input.name === 'memory_briefing' ? text({ pages: [{ title: 'ok', snippet: 'a durable rule' }] }) : text({ hits: [] }),
      );
      const result = await service.build({ projectId: 'project-1', query: '' });
      expect(result.warnings).toBeUndefined();
    });
  });

  describe('review fixes', () => {
    it('B1: strips record IDs from an opaque JSON-object query blob (no discrete list)', async () => {
      // A JSON object that is not a recognized list shape must NOT leak internal ids.
      const blob = { summary: 'token rotation guidance', id: 'internal-query-record-123' };
      const { service } = serviceWith((input) => (input.name === 'memory_query' ? text(blob) : text({ pages: [] })));
      const result = await service.build({ projectId: 'project-1', query: 'token' });
      const content = result.projectMemory?.entries[0]?.content ?? '';
      expect(content).toContain('token rotation guidance');
      expect(content).not.toContain('internal-query-record-123');
    });

    it('B1: strips record IDs from an opaque JSON-object briefing blob', async () => {
      const blob = { overview: 'always use parameterized queries', id: 'internal-briefing-record-999' };
      const { service } = serviceWith((input) => (input.name === 'memory_briefing' ? text(blob) : text({ hits: [] })));
      const result = await service.build({ projectId: 'project-1', query: '' });
      const content = result.projectMemory?.profile?.content ?? '';
      expect(content).toContain('always use parameterized queries');
      expect(content).not.toContain('internal-briefing-record-999');
    });

    it('H2: importance uses whole-word matching (no "log" in "dialog"/"catalog", no "temp" in "template")', async () => {
      const pages = [
        // Contains ONLY substring false-positives, no real transience/durability markers.
        { id: 'p1', title: 'A', snippet: 'the dialog and catalog template for the login screen' },
        // A genuine durable rule.
        { id: 'p2', title: 'B', snippet: 'You must always follow this rule' },
      ];
      const { service } = serviceWith((input) => (input.name === 'memory_briefing' ? text({ pages }) : text({ hits: [] })));
      const result = await service.build({ projectId: 'project-1', query: '' });
      const content = result.projectMemory?.profile?.content ?? '';
      // The real rule ranks above the substring-only page (which must NOT be penalized as transient).
      expect(content.indexOf('must always follow')).toBeLessThan(content.indexOf('dialog and catalog'));
    });

    it('H3: pt-BR durable markers get an importance boost above pt-BR transient notes', async () => {
      const pages = [
        { id: 'p1', title: 'Rascunho', snippet: 'anotação temporária de rascunho sobre o layout' },
        { id: 'p2', title: 'Regra', snippet: 'Sempre use consultas parametrizadas; esta é uma convenção obrigatória' },
      ];
      const { service } = serviceWith((input) => (input.name === 'memory_briefing' ? text({ pages }) : text({ hits: [] })));
      const result = await service.build({ projectId: 'project-1', query: '' });
      const content = result.projectMemory?.profile?.content ?? '';
      expect(content.indexOf('consultas parametrizadas')).toBeLessThan(content.indexOf('anotação temporária'));
    });

    it('M4: query matches in title/path outrank matches only in a long body', async () => {
      const hits = [
        { id: 'r1', path: 'notes/other', title: 'Other', snippet: `${'filler '.repeat(50)} gateway ${'filler '.repeat(50)}` },
        { id: 'r2', path: 'rules/gateway', title: 'Gateway routing', snippet: 'short note' },
      ];
      const { service } = serviceWith((input) => (input.name === 'memory_query' ? text({ hits }) : text({ pages: [] })));
      const result = await service.build({ projectId: 'project-1', query: 'gateway' });
      const content = result.projectMemory?.entries[0]?.content ?? '';
      // Title/path match (r2) ranks above the body-only mention (r1).
      expect(content.indexOf('Gateway routing')).toBeLessThan(content.indexOf('Other'));
    });
  });
});
