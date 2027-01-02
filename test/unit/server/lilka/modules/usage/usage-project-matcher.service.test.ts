import { describe, expect, it } from 'bun:test';
import { homedir } from 'node:os';
import path from 'node:path';
import { type DedupExternalEvent, type DedupLilkaCall, UsageProjectMatcherService } from '@/server/lilka/usage/domain/services/usage-project-matcher.service';
import { resolveWorkspaceTempDirectory } from '@/server/shared/helpers/lilka-data-directory';

function makeLilkaCall(overrides: Partial<DedupLilkaCall> & { id: string; occurredAtMs: number }): DedupLilkaCall {
  return {
    providerKind: 'acp',
    acpSessionId: null,
    cwd: '/work/apps/lilka',
    projectId: 'proj-lilka',
    projectName: 'Lilka',
    rawModel: 'unknown',
    hasGenericModel: true,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    cacheWrite1hTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    providerCredits: 0,
    hasExactTokens: false,
    ...overrides,
  };
}

function makeExtEvent(overrides: Partial<DedupExternalEvent> & { id: string; occurredAtMs: number }): DedupExternalEvent {
  return {
    source: 'claude',
    sessionId: null,
    cwd: '/work/apps/lilka',
    rawModel: 'claude-sonnet-4-5',
    inputTokens: 1_000,
    outputTokens: 500,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    cacheWrite1hTokens: 0,
    reasoningTokens: 0,
    reasoningIncludedInOutput: false,
    totalTokens: 1_500,
    providerCredits: null,
    tokenAccuracy: 'exact',
    ...overrides,
  };
}

describe('UsageProjectMatcherService', () => {
  const matcher = new UsageProjectMatcherService();

  it('matches longest-prefix Lilka project paths, subprojects, worktrees, and Home workspace-tmp digests', () => {
    const home = homedir();
    const index = matcher.buildProjectIndex([
      { id: 'proj-home', name: 'Default', localFolderPath: home },
      { id: 'proj-parent', name: 'Monorepo', localFolderPath: '/work/apps' },
      {
        id: 'proj-lilka',
        name: 'Lilka',
        localFolderPath: '/work/apps/lilka',
        subprojects: [{ path: 'packages/cli', name: 'CLI' }],
        workspaceSelection: {
          members: [{ repositoryPath: '/work/apps/lilka', worktreePath: '/work/worktrees/lilka-feat-usage' }],
        },
      },
    ]);

    expect(matcher.matchCwd('/work/apps/lilka/src/server', index)).toEqual({
      projectId: 'proj-lilka',
      projectName: 'Lilka',
      kind: 'lilka',
      isHome: false,
    });

    expect(matcher.matchCwd('/work/worktrees/lilka-feat-usage/src', index)).toEqual({
      projectId: 'proj-lilka',
      projectName: 'Lilka',
      kind: 'lilka',
      isHome: false,
    });

    expect(matcher.matchCwd(home, index)).toEqual({
      projectId: 'proj-home',
      projectName: 'Default',
      kind: 'lilka',
      isHome: true,
    });

    const externalChild = path.join(home, 'scratch-repo');
    const externalMatch = matcher.matchCwd(externalChild, index);
    expect(externalMatch.kind).toBe('external');
    expect(externalMatch.projectId).toBe(`external:${matcher.normalizePath(externalChild)}`);

    const tmpDir = resolveWorkspaceTempDirectory('/work/apps/lilka', '/tmp');
    expect(matcher.isLilkaWorkspaceTmpPath(tmpDir)).toBe(true);
    expect(matcher.matchCwd(tmpDir, index).projectId).toBe('proj-lilka');

    // Home project digest is also registered in byWorkspaceTmpDigest
    const homeTmpDir = resolveWorkspaceTempDirectory(home, '/tmp');
    expect(matcher.matchCwd(homeTmpDir, index)).toEqual({
      projectId: 'proj-home',
      projectName: 'Default',
      kind: 'lilka',
      isHome: true,
    });
  });

  it('deduplicates external events matching acpSessionId or lilka-workspace-tmp and enriches unmeasured calls', () => {
    const index = matcher.buildProjectIndex([{ id: 'proj-lilka', name: 'Lilka', localFolderPath: '/work/apps/lilka' }]);
    const tmpDir = resolveWorkspaceTempDirectory('/work/apps/lilka', '/tmp');
    const baseTime = Date.parse('2026-12-17T12:00:00Z');

    const result = matcher.deduplicateAndEnrich(
      [
        makeLilkaCall({ id: 'lilka-acp-1', acpSessionId: 'claude-sess-123', occurredAtMs: baseTime, rawModel: 'acp' }),
        makeLilkaCall({
          id: 'lilka-acp-2',
          acpSessionId: null,
          cwd: tmpDir,
          occurredAtMs: baseTime + 60_000,
          rawModel: 'claude-sonnet-4-5',
          hasGenericModel: false,
          inputTokens: 1_000,
          outputTokens: 500,
          totalTokens: 1_500,
          hasExactTokens: true,
        }),
      ],
      [
        makeExtEvent({
          id: 'ext-1',
          sessionId: 'claude-sess-123',
          occurredAtMs: baseTime + 2_000,
          inputTokens: 40_000,
          outputTokens: 5_000,
          cacheReadTokens: 10_000,
          cacheWriteTokens: 2_000,
          totalTokens: 57_000,
        }),
        makeExtEvent({ id: 'ext-2-tmp', sessionId: 'other-sess', cwd: tmpDir, occurredAtMs: baseTime + 65_000 }),
        makeExtEvent({
          id: 'ext-3-standalone',
          source: 'cursor',
          sessionId: 'cursor-sess-999',
          occurredAtMs: baseTime + 120_000,
          inputTokens: 20_000,
          outputTokens: 4_000,
          totalTokens: 24_000,
        }),
      ],
      index,
    );

    expect(result.deduplicatedCount).toBe(2);
    expect(result.enrichedCount).toBe(1);
    expect(result.externalEvents.map((e) => e.id)).toEqual(['ext-3-standalone']);

    const enrichedCall = result.lilkaCalls.find((c) => c.id === 'lilka-acp-1')!;
    expect(enrichedCall.hasExactTokens).toBe(true);
    expect(enrichedCall.enrichedFromExternal).toBe(true);
    expect(enrichedCall.enrichedFromSource).toBe('claude');
    expect(enrichedCall.rawModel).toBe('claude-sonnet-4-5');
    expect(enrichedCall.totalTokens).toBe(57_000);

    const untouchedCall = result.lilkaCalls.find((c) => c.id === 'lilka-acp-2')!;
    expect(untouchedCall.enrichedFromExternal).toBeUndefined();
    expect(untouchedCall.totalTokens).toBe(1_500);
  });

  it('matches warm-session multi-turn intervals, preserves resumed turns hours later, and guards workspace-tmp session mismatch', () => {
    const index = matcher.buildProjectIndex([{ id: 'proj-lilka', name: 'Lilka', localFolderPath: '/work/apps/lilka' }]);
    const tmpDir = resolveWorkspaceTempDirectory('/work/apps/lilka', '/tmp');
    const unknownTmpDir = resolveWorkspaceTempDirectory('/work/apps/unregistered', '/tmp');
    const baseTime = Date.parse('2026-12-17T12:00:00Z');

    const result = matcher.deduplicateAndEnrich(
      [
        makeLilkaCall({
          id: 'turn-1',
          acpSessionId: 'warm-sess',
          occurredAtMs: baseTime,
          startedAtMs: baseTime,
          completedAtMs: baseTime + 120_000,
        }),
        makeLilkaCall({
          id: 'turn-2',
          acpSessionId: 'warm-sess',
          occurredAtMs: baseTime + 130_000,
          startedAtMs: baseTime + 130_000,
          completedAtMs: baseTime + 200_000,
        }),
      ],
      [
        makeExtEvent({
          id: 'ext-turn-1',
          sessionId: 'warm-sess',
          occurredAtMs: baseTime + 90_000,
          totalTokens: 5_000,
          inputTokens: 4_000,
          outputTokens: 1_000,
        }),
        makeExtEvent({
          id: 'ext-turn-2',
          sessionId: 'warm-sess',
          occurredAtMs: baseTime + 145_000,
          totalTokens: 9_000,
          inputTokens: 7_000,
          outputTokens: 2_000,
        }),
        // Resumed 3 hours later outside Lilka -> MUST NOT be dropped!
        makeExtEvent({ id: 'ext-resumed-later', sessionId: 'warm-sess', occurredAtMs: baseTime + 3 * 60 * 60 * 1000 }),
        // Different non-null sessionId on workspace-tmp -> MUST NOT match turn-1/turn-2!
        makeExtEvent({ id: 'ext-mismatched-sess', sessionId: 'different-sess', cwd: tmpDir, occurredAtMs: baseTime + 10_000 }),
        // Unregistered workspace-tmp digest -> MUST NOT blindly match!
        makeExtEvent({ id: 'ext-unknown-tmp', sessionId: null, cwd: unknownTmpDir, occurredAtMs: baseTime + 10_000 }),
      ],
      index,
    );

    expect(result.deduplicatedCount).toBe(2);
    expect(result.externalEvents.map((e) => e.id)).toEqual(['ext-resumed-later', 'ext-mismatched-sess', 'ext-unknown-tmp']);
    expect(result.lilkaCalls.find((c) => c.id === 'turn-1')!.totalTokens).toBe(5_000);
    expect(result.lilkaCalls.find((c) => c.id === 'turn-2')!.totalTokens).toBe(9_000);
  });

  it('preserves providerCredits from estimated Kiro events and splits multi-model ACP enrichments cleanly', () => {
    const baseTime = Date.parse('2026-12-17T12:00:00Z');
    const result = matcher.deduplicateAndEnrich(
      [
        makeLilkaCall({ id: 'kiro-call', acpSessionId: 'kiro-sess', occurredAtMs: baseTime, rawModel: 'unknown', hasGenericModel: true }),
        makeLilkaCall({ id: 'multi-model-call', acpSessionId: 'claude-multi', occurredAtMs: baseTime + 10_000, rawModel: 'unknown', hasGenericModel: true }),
      ],
      [
        makeExtEvent({
          id: 'kiro-ext',
          source: 'kiro',
          sessionId: 'kiro-sess',
          occurredAtMs: baseTime + 1_000,
          rawModel: 'auto',
          inputTokens: 2_000,
          outputTokens: 500,
          totalTokens: 2_500,
          providerCredits: 4.25,
          tokenAccuracy: 'estimated',
        }),
        makeExtEvent({
          id: 'claude-sonnet-ext',
          source: 'claude',
          sessionId: 'claude-multi',
          occurredAtMs: baseTime + 11_000,
          rawModel: 'claude-sonnet-4-5',
          inputTokens: 10_000,
          outputTokens: 2_000,
          totalTokens: 12_000,
        }),
        makeExtEvent({
          id: 'claude-haiku-ext',
          source: 'claude',
          sessionId: 'claude-multi',
          occurredAtMs: baseTime + 12_000,
          rawModel: 'claude-haiku-4-5',
          inputTokens: 3_000,
          outputTokens: 500,
          totalTokens: 3_500,
        }),
      ],
    );

    const kiroCall = result.lilkaCalls.find((c) => c.id === 'kiro-call')!;
    expect(kiroCall.enrichedFromExternal).toBe(true);
    expect(kiroCall.hasExactTokens).toBe(false);
    expect(kiroCall.providerCredits).toBe(4.25);
    expect(kiroCall.rawModel).toBe('auto');

    const multiCopies = result.lilkaCalls.filter((c) => c.id.startsWith('multi-model-call'));
    expect(multiCopies).toHaveLength(2);
    expect(multiCopies.map((c) => c.rawModel)).toEqual(['claude-sonnet-4-5', 'claude-haiku-4-5']);
    expect(multiCopies.every((c) => c.projectId === 'proj-lilka' && c.projectName === 'Lilka')).toBe(true);
  });
});
