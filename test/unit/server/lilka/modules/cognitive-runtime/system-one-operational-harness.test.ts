import { describe, expect, test } from 'bun:test';
import { access } from 'node:fs/promises';
import { createSystemOneOperationalHarness, type OperationalScenarioId } from '../../../../../fixtures/cognitive-runtime/system-one-operational-harness';

describe('S1OA-26/31 transport-neutral operational harness', () => {
  test('keeps one immutable configuration across isolated MCP, filesystem, Git and knowledge transports', async () => {
    const harness = await createSystemOneOperationalHarness();
    const ids: OperationalScenarioId[] = ['jira-tickets', 'folder-lookup', 'git-status', 'project-knowledge'];
    try {
      const originalConfiguration = structuredClone(harness.configuration);
      const results = await Promise.all(ids.map((id) => harness.run(id)));

      expect(results.map(({ status }) => status)).toEqual(['completed', 'completed', 'completed', 'completed']);
      expect(new Set(results.map(({ effectivePolicyHash }) => effectivePolicyHash))).toEqual(new Set([harness.effectivePolicyHash]));
      expect(new Set(results.map(({ capabilitySetHash }) => capabilitySetHash))).toEqual(new Set([harness.capabilitySetHash]));
      expect(results.map(({ observations }) => observations[0]?.capability.kind)).toEqual(['mcp', 'filesystem', 'tool', 'knowledge']);
      expect(results.every(({ gitBefore, gitAfter }) => gitBefore === gitAfter)).toBe(true);
      expect(harness.generativeRequests).toEqual([]);
      expect(harness.configuration).toEqual(originalConfiguration);
    } finally {
      const root = harness.root;
      await harness.close();
      expect(access(root)).rejects.toThrow();
    }
  });
});
