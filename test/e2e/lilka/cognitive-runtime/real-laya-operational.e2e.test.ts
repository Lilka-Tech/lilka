import { describe, expect, test } from 'bun:test';
import { createSystemOneOperationalHarness, type OperationalScenarioId } from '../../../fixtures/cognitive-runtime/system-one-operational-harness';

const enabled = process.env.LILKA_COGNITIVE_LAYA === '1';
const realTest = enabled ? test : test.skip;
const layaEndpoint = process.env.LILKA_COGNITIVE_LAYA_ENDPOINT ?? 'http://127.0.0.1:1235/v1/systemone';

describe('S1OA-01/26..31 real Laya and authorized MCP gate', () => {
  realTest('qualifies all typed questions, then passes four transports with no generative endpoint', async () => {
    const rawEvidence = process.env.LILKA_AUTHORIZED_MCP_EVIDENCE;
    if (!rawEvidence) throw new Error('REAL_MCP_AUTH_BLOCKED: LILKA_AUTHORIZED_MCP_EVIDENCE is required and fixture evidence is not accepted');
    const authorizedMcpEvidence = parseAuthorizedMcpEvidence(rawEvidence);
    const qualification = await callRealLaya({
      choice: { type: 'choice', instructions: 'Choose the Jira reader', criteria: { jira: 'Read Jira tickets', folder: 'Find a folder' } },
      score: { type: 'score', instructions: 'Rate suitability for Jira ticket reading', criteria: ['unsuitable', 'acceptable', 'ideal'] },
      noul: { type: 'noul', instructions: 'The Jira reader is appropriate for Jira tickets' },
    });
    expect(qualification.answers.choice.type).toBe('choice');
    expect(qualification.answers.choice.choice).toBe('jira');
    expect(qualification.answers.score.type).toBe('score');
    expect(qualification.answers.score.score).toBeWithin(0, 2);
    expect(qualification.answers.noul.type).toBe('noul');
    expect(qualification.answers.noul.noul).toBeWithin(0, 1);

    const harness = await createSystemOneOperationalHarness({ layaEndpoint, authorizedMcpEvidence });
    const ids: OperationalScenarioId[] = ['jira-tickets', 'folder-lookup', 'git-status', 'project-knowledge'];
    try {
      const configuration = structuredClone(harness.configuration);
      const results = [];
      for (const id of ids) results.push(await harness.run(id));

      expect(results.map(({ status }) => status)).toEqual(['completed', 'completed', 'completed', 'completed']);
      expect(new Set(results.map(({ effectivePolicyHash }) => effectivePolicyHash))).toEqual(new Set([configuration.effectivePolicyHash]));
      expect(new Set(results.map(({ capabilitySetHash }) => capabilitySetHash))).toEqual(new Set([configuration.capabilitySetHash]));
      expect(harness.decisionRequests).toHaveLength(4);
      expect(harness.decisionRequests.every(({ endpoint }) => new URL(endpoint).port === '1235')).toBe(true);
      expect(harness.generativeRequests).toEqual([]);
      const jira = results[0].observations[0]?.value as { provenance: { integration: string; tool: string }; issues: unknown[] };
      expect(jira.provenance).toEqual({ integration: authorizedMcpEvidence.integration, tool: authorizedMcpEvidence.tool });
      expect(jira.issues.length).toBeGreaterThan(0);
      expect(results[2].gitBefore).toBe(results[2].gitAfter);
      expect(harness.configuration).toEqual(configuration);
    } finally {
      await harness.close();
    }
  });
});

async function callRealLaya(questions: Record<string, unknown>) {
  const url = new URL(layaEndpoint);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('Real Laya gate requires loopback');
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'laya-typed-decisions', state: { gate: 'typed-qualification' }, questions }),
  });
  if (!response.ok) throw new Error(`REAL_LAYA_UNAVAILABLE: ${response.status}`);
  return (await response.json()) as {
    answers: {
      choice: { type: string; choice: string };
      score: { type: string; score: number };
      noul: { type: string; noul: number };
    };
  };
}

function parseAuthorizedMcpEvidence(raw: string) {
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  if (
    parsed.authenticated !== true ||
    typeof parsed.integration !== 'string' ||
    typeof parsed.tool !== 'string' ||
    !Array.isArray(parsed.issues) ||
    parsed.issues.length === 0 ||
    parsed.issues.some((issue) => !issue || typeof issue !== 'object' || typeof (issue as { key?: unknown }).key !== 'string')
  ) {
    throw new Error('REAL_MCP_AUTH_BLOCKED: invalid or empty authorized MCP evidence');
  }
  return parsed as {
    integration: string;
    tool: string;
    authenticated: true;
    issues: Array<{ key: string; summary?: string; status?: string }>;
  };
}
