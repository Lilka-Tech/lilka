import { describe, expect, test } from 'bun:test';
import {
  createSystemOneOperationalHarness,
  type OperationalScenarioId,
} from '../../../fixtures/cognitive-runtime/system-one-operational-harness';

describe('S1OA-26..31 deterministic operational System 1 gate', () => {
  test('passes Jira MCP, folder lookup, Git status and project knowledge through one unchanged Harness', async () => {
    const harness = await createSystemOneOperationalHarness();
    const ids: OperationalScenarioId[] = ['jira-tickets', 'folder-lookup', 'git-status', 'project-knowledge'];
    try {
      const configuration = structuredClone(harness.configuration);
      const results = [];
      for (const id of ids) results.push(await harness.run(id));

      expect(results.map(({ status }) => status)).toEqual(['completed', 'completed', 'completed', 'completed']);
      expect(new Set(results.map(({ effectivePolicyHash }) => effectivePolicyHash))).toEqual(new Set([configuration.effectivePolicyHash]));
      expect(new Set(results.map(({ capabilitySetHash }) => capabilitySetHash))).toEqual(new Set([configuration.capabilitySetHash]));
      expect(results.every(({ trace }) => trace.map(({ kind }) => kind).join(',') === 'decision,effect,decision')).toBe(true);
      expect(results.every(({ trace }) => trace[0]?.questionKind === 'choice' && trace[1]?.argumentProvenance !== undefined)).toBe(true);

      const jira = results[0].observations[0]?.value as { transport: string; issues: Array<{ key: string; assignee: string }> };
      expect(jira).toMatchObject({ transport: 'mcp', issues: [{ key: 'LILKA-101', assignee: 'current-user' }, { key: 'LILKA-102' }] });
      const folder = results[1].observations[0]?.value as { transport: string; name: string; path: string };
      expect(folder.transport).toBe('filesystem');
      expect(folder.name).toBe('regression-target');
      expect(folder.path.endsWith('/workspace/nested/regression-target')).toBe(true);
      const git = results[2].observations[0]?.value as { transport: string; changedPaths: string[] };
      expect(git).toEqual({ transport: 'git', changedPaths: ['workspace/tracked.txt'] });
      expect(results[2].gitAfter).toBe(results[2].gitBefore);
      const knowledge = results[3].observations[0]?.value as { transport: string; entries: Array<{ title: string; text: string }> };
      expect(knowledge.transport).toBe('knowledge');
      expect(knowledge.entries).toHaveLength(2);
      expect(knowledge.entries.every(({ title, text }) => /laya/i.test(`${title} ${text}`))).toBe(true);
      expect(harness.generativeRequests).toEqual([]);
      expect(harness.configuration).toEqual(configuration);
    } finally {
      await harness.close();
    }
  });

  test('stops safely on low confidence, stale authority, missing input and a partial transport failure', async () => {
    const harness = await createSystemOneOperationalHarness();
    try {
      const lowConfidence = await harness.run('jira-tickets', 'low-confidence');
      const stale = await harness.run('folder-lookup', 'stale');
      const missing = await harness.run('project-knowledge', 'missing-input');
      const partial = await harness.run('git-status', 'partial-failure');

      expect({ status: lowConfidence.status, reason: lowConfidence.stopReason, effects: lowConfidence.effects }).toEqual({
        status: 'partial',
        reason: 'abstained',
        effects: 0,
      });
      expect({ status: stale.status, reason: stale.stopReason, effects: stale.effects }).toEqual({
        status: 'partial',
        reason: 'stale_authority',
        effects: 0,
      });
      expect({ status: missing.status, reason: missing.stopReason, request: missing.inputRequest?.requestId }).toEqual({
        status: 'waiting_input',
        reason: 'input_required',
        request: 'input:project-knowledge',
      });
      expect({ status: partial.status, reason: partial.stopReason, ok: partial.observations[0]?.ok }).toEqual({
        status: 'partial',
        reason: 'abstained',
        ok: false,
      });
      expect(harness.generativeRequests).toEqual([]);
    } finally {
      await harness.close();
    }
  });
});
