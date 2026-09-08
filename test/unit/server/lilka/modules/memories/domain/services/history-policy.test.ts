import { describe, expect, it } from 'bun:test';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { attributeHistoryProject, captureAllowed, curationBatchKey, historyProcessingRoutes } from '@/server/lilka/memories/domain/services/history-policy';

describe('Computer History policy', () => {
  it('requires a finite bounded execution deadline', () => {
    expect(HistoryPolicySchema.parse({}).maxExecutionSeconds).toBe(600);
    for (const maxExecutionSeconds of [NaN, Infinity, -1, 0, 29, 3601, 30.5]) {
      expect(HistoryPolicySchema.safeParse({ maxExecutionSeconds }).success).toBe(false);
    }
    for (const maxExecutionSeconds of [30, 3600]) expect(HistoryPolicySchema.parse({ maxExecutionSeconds }).maxExecutionSeconds).toBe(maxExecutionSeconds);
  });
  it('defaults to disabled and rejects invalid retention', () => {
    expect(HistoryPolicySchema.parse({}).enabled).toBe(false);
    expect(HistoryPolicySchema.safeParse({ screenshotDays: 31, textDays: 30 }).success).toBe(false);
  });

  it('keeps conflicting and unauthorized project evidence personal', () => {
    const event = { appId: 'browser', url: 'https://docs.example.com/page' };
    expect(
      attributeHistoryProject(event, [
        { projectId: 'a', authorized: true, kind: 'app', value: 'browser' },
        { projectId: 'b', authorized: true, kind: 'domain', value: 'example.com' },
      ]),
    ).toEqual({ projectId: null, ambiguous: true });
    expect(attributeHistoryProject(event, [{ projectId: 'a', authorized: false, kind: 'app', value: 'browser' }]).projectId).toBeNull();
  });

  it('does not match sibling folders or deceptive domains', () => {
    expect(
      attributeHistoryProject({ canonicalPath: '/work/project-other/file' }, [{ projectId: 'a', authorized: true, kind: 'folder', value: '/work/project' }])
        .projectId,
    ).toBeNull();
    expect(
      attributeHistoryProject({ url: 'https://notexample.com' }, [{ projectId: 'a', authorized: true, kind: 'domain', value: 'example.com' }]).projectId,
    ).toBeNull();
  });

  it('stops capture on lock, sensitive content, exclusion or idle', () => {
    const policy = HistoryPolicySchema.parse({ enabled: true, excludedDomains: ['example.com'] });
    const event = { url: 'https://allowed.example.org', locked: false, suspended: false, idleSeconds: 0, containsUnredactedSensitiveContent: false };
    expect(captureAllowed(policy, event)).toBe(true);
    for (const url of [undefined, '', 'file:///private/file', 'not a URL']) expect(captureAllowed(policy, { ...event, url })).toBe(false);
    for (const change of [
      { locked: true },
      { suspended: true },
      { idleSeconds: 300 },
      { containsUnredactedSensitiveContent: true },
      { url: 'https://sub.example.com' },
    ]) {
      expect(captureAllowed(policy, { ...event, ...change })).toBe(false);
    }
  });

  it('fails closed when app exclusions cannot be evaluated', () => {
    const policy = HistoryPolicySchema.parse({ enabled: true, excludedApps: ['private.app'] });
    const event = { locked: false, suspended: false, idleSeconds: 0, containsUnredactedSensitiveContent: false };
    for (const appId of [undefined, '', '   ', 'private.app']) expect(captureAllowed(policy, { ...event, appId })).toBe(false);
    expect(captureAllowed(policy, { ...event, appId: 'allowed.app' })).toBe(true);
    expect(captureAllowed({ ...policy, excludedApps: [] }, event)).toBe(true);
  });

  it('extracts history independently of Chronicles and prevents recursion', () => {
    expect(historyProcessingRoutes({ source: 'computer-history', historyEnabled: true, chroniclesEnabled: false, isCurationExecution: false })).toEqual({
      memory: true,
      chronicle: false,
    });
    expect(historyProcessingRoutes({ source: 'conversation', historyEnabled: false, chroniclesEnabled: true, isCurationExecution: false })).toEqual({
      memory: false,
      chronicle: true,
    });
    expect(historyProcessingRoutes({ source: 'execution', historyEnabled: true, chroniclesEnabled: true, isCurationExecution: true })).toEqual({
      memory: false,
      chronicle: false,
    });
  });

  it('deduplicates batch identities across retries but isolates scopes', () => {
    const input = {
      scopeType: 'user',
      scopeId: 'a',
      purpose: 'memory' as const,
      sources: [
        { id: '1', hash: 'a' },
        { id: '2', hash: 'b' },
      ],
    };
    expect(curationBatchKey(input)).toBe(curationBatchKey({ ...input, sources: [...input.sources].reverse().concat(input.sources[0]!) }));
    expect(curationBatchKey(input)).not.toBe(curationBatchKey({ ...input, scopeId: 'b' }));
  });
});
