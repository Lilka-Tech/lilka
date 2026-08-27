import { describe, expect, it } from 'bun:test';
import type { ChangeScopeEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope.entity';
import type { WorkspaceLeaseEntity } from '@/server/lilka/change-scopes/domain/entities/workspace-lease.entity';
import { ChangeScopeFreshness, ChangeScopeOwnerKind, ChangeScopeStatus } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import {
  buildChangeScopeOwner,
  compareChangeScopePrecedence,
  dedupeChangeScopeSummariesByOwner,
  normalizeActiveAgents,
  normalizeChangedFiles,
  normalizeScopeFreshness,
  normalizeScopeStatus,
} from '@/server/lilka/change-scopes/domain/services/change-scope-response-normalizer';

const baseScope = {
  id: '11111111-1111-4111-8111-111111111111',
  projectId: '22222222-2222-4222-8222-222222222222',
  repositoryPath: '/tmp/repo',
  destinationBranch: 'main',
  baseSha: 'abc',
  changeVersion: 1,
  pendingFeedback: false,
  createdAt: new Date(),
  updatedAt: new Date(),
} as ChangeScopeEntity;

describe('change-scope-response.mapper', () => {
  it('builds valid agent_run owners and rejects incomplete rows', () => {
    expect(
      buildChangeScopeOwner({
        ...baseScope,
        ownerKind: ChangeScopeOwnerKind.AGENT_RUN,
        agentId: 'agent',
        conversationId: 'conversation',
        generationRunId: 'run',
      }),
    ).toEqual({
      kind: ChangeScopeOwnerKind.AGENT_RUN,
      agentId: 'agent',
      conversationId: 'conversation',
      generationRunId: 'run',
    });

    expect(
      buildChangeScopeOwner({
        ...baseScope,
        ownerKind: ChangeScopeOwnerKind.AGENT_RUN,
        agentId: 'agent',
        conversationId: '',
        generationRunId: 'run',
      }),
    ).toBeNull();
  });

  it('normalizes changedFiles from arrays, csv strings, and empty values', () => {
    expect(normalizeChangedFiles(['a.ts', ''])).toEqual(['a.ts']);
    expect(normalizeChangedFiles('a.ts,b.ts')).toEqual(['a.ts', 'b.ts']);
    expect(normalizeChangedFiles('')).toEqual([]);
    expect(normalizeChangedFiles(null)).toEqual([]);
  });

  it('filters active agents missing execution ids and empty step ids', () => {
    const leases = [
      { agentId: 'agent', stepId: '', executionId: 'exec' },
      { agentId: 'agent', stepId: 'step', executionId: '' },
      { agentId: 'agent', stepId: 'step', executionId: 'exec' },
    ] as WorkspaceLeaseEntity[];

    expect(normalizeActiveAgents(leases)).toEqual([
      { agentId: 'agent', stepId: null, executionId: 'exec' },
      { agentId: 'agent', stepId: 'step', executionId: 'exec' },
    ]);
  });

  it('accepts only known status and freshness values', () => {
    expect(normalizeScopeStatus(ChangeScopeStatus.ACTIVE)).toBe(ChangeScopeStatus.ACTIVE);
    expect(normalizeScopeStatus('legacy_status')).toBeNull();
    expect(normalizeScopeFreshness(ChangeScopeFreshness.LIVE)).toBe(ChangeScopeFreshness.LIVE);
    expect(normalizeScopeFreshness('legacy_freshness')).toBeNull();
  });

  it('dedupes duplicate chat workspaces and keeps the most actionable scope', () => {
    const older = {
      id: 'scope-old',
      owner: {
        kind: ChangeScopeOwnerKind.AGENT_RUN,
        agentId: 'agent',
        conversationId: 'conversation-1',
        generationRunId: 'run-1',
      },
      status: ChangeScopeStatus.QUIESCENT,
      pendingFeedback: false,
      fileCount: 1,
      lastMeaningfulActivityAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    const newer = {
      id: 'scope-new',
      owner: {
        kind: ChangeScopeOwnerKind.AGENT_RUN,
        agentId: 'agent',
        conversationId: 'conversation-1',
        generationRunId: 'run-2',
      },
      status: ChangeScopeStatus.QUIESCENT,
      pendingFeedback: false,
      fileCount: 2,
      lastMeaningfulActivityAt: new Date('2026-01-02T00:00:00.000Z'),
    };
    const review = {
      id: 'scope-review',
      owner: {
        kind: ChangeScopeOwnerKind.AGENT_RUN,
        agentId: 'agent',
        conversationId: 'conversation-2',
        generationRunId: 'run-3',
      },
      status: ChangeScopeStatus.REVIEW_PENDING,
      pendingFeedback: true,
      fileCount: 0,
      lastMeaningfulActivityAt: new Date('2026-01-03T00:00:00.000Z'),
    };

    expect(compareChangeScopePrecedence(newer, older)).toBeGreaterThan(0);
    expect(dedupeChangeScopeSummariesByOwner([older, newer, review]).map((scope) => scope.id)).toEqual(['scope-review', 'scope-new']);
  });

  it('never keeps an integrated scope when a pending duplicate exists for the same chat', () => {
    const integrated = {
      id: 'scope-integrated',
      owner: {
        kind: ChangeScopeOwnerKind.AGENT_RUN,
        agentId: 'agent',
        conversationId: 'conversation-1',
        generationRunId: 'run-1',
      },
      status: ChangeScopeStatus.INTEGRATED,
      pendingFeedback: false,
      fileCount: 3,
      lastMeaningfulActivityAt: new Date('2026-01-04T00:00:00.000Z'),
    };
    const pending = {
      id: 'scope-pending',
      owner: {
        kind: ChangeScopeOwnerKind.AGENT_RUN,
        agentId: 'agent',
        conversationId: 'conversation-1',
        generationRunId: 'run-2',
      },
      status: ChangeScopeStatus.QUIESCENT,
      pendingFeedback: false,
      fileCount: 1,
      lastMeaningfulActivityAt: new Date('2026-01-01T00:00:00.000Z'),
    };

    expect(compareChangeScopePrecedence(integrated, pending)).toBeLessThan(0);
    expect(dedupeChangeScopeSummariesByOwner([integrated, pending]).map((scope) => scope.id)).toEqual(['scope-pending']);
  });

  it('treats integratedAt metadata as integrated when choosing owner precedence', () => {
    const integratedByTimestamp = {
      id: 'scope-integrated-at',
      owner: {
        kind: ChangeScopeOwnerKind.AGENT_RUN,
        agentId: 'agent',
        conversationId: 'conversation-1',
        generationRunId: 'run-1',
      },
      status: ChangeScopeStatus.QUIESCENT,
      pendingFeedback: false,
      fileCount: 3,
      integratedAt: new Date('2026-01-04T00:00:00.000Z'),
      lastMeaningfulActivityAt: new Date('2026-01-04T00:00:00.000Z'),
    };
    const pending = {
      id: 'scope-pending',
      owner: {
        kind: ChangeScopeOwnerKind.AGENT_RUN,
        agentId: 'agent',
        conversationId: 'conversation-1',
        generationRunId: 'run-2',
      },
      status: ChangeScopeStatus.ACTIVE,
      pendingFeedback: false,
      fileCount: 1,
      lastMeaningfulActivityAt: new Date('2026-01-05T00:00:00.000Z'),
    };

    expect(compareChangeScopePrecedence(integratedByTimestamp, pending)).toBeLessThan(0);
    expect(dedupeChangeScopeSummariesByOwner([integratedByTimestamp, pending]).map((scope) => scope.id)).toEqual(['scope-pending']);
  });
});
