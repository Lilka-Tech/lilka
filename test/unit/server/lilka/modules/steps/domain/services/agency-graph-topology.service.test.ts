import { describe, expect, it } from 'bun:test';
import { AgencyGraphTopologyService } from '@/server/lilka/steps/domain/services/agency-graph-topology.service';

const service = new AgencyGraphTopologyService();
const executor = { id: 'executor', name: 'Executor', agentId: 'agent-1', allowedNextStepIds: ['review'] };
const reviewer = { id: 'review', name: 'Reviewer', agentId: 'agent-2', allowedNextStepIds: [] };

describe('AgencyGraphTopologyService', () => {
  it('validates an explicit entry and ignores input array order', () => {
    expect(service.validate({ id: 'agency', name: 'Agency', entryStepId: 'executor', steps: [reviewer, executor] }).entryStep?.id).toBe('executor');
  });

  it('traverses non-executable connector nodes without treating them as entries', () => {
    const connector = { id: 'connector', name: 'Connector', allowedNextStepIds: ['review'] };
    expect(
      service.validate({
        id: 'agency',
        name: 'Incident',
        entryStepId: 'executor',
        steps: [reviewer, connector, { ...executor, allowedNextStepIds: ['connector'] }],
      }).entryStep?.id,
    ).toBe('executor');
  });

  it('reports disconnected executable roots with names and ids', () => {
    expect(() =>
      service.validate({
        id: 'agency',
        name: 'Self Improvement',
        entryStepId: 'executor',
        steps: [executor, reviewer, { id: 'orphan', name: 'Orphan', agentId: 'agent-3', allowedNextStepIds: [] }],
      }),
    ).toThrow(/Orphan \(orphan\)/);
  });

  it('rejects terminal and parallel-child entries', () => {
    const steps = [
      { id: 'parallel', name: 'Parallel', parallelChildren: [{ id: 'child', name: 'Child', parentId: 'parallel', agentId: 'agent-1' }] },
      { id: 'final', name: 'Finalizado', stepKind: 'final' },
    ];
    expect(() => service.assertEntryReference({ id: 'agency', name: 'Agency', steps }, 'child')).toThrow(/executable, nonterminal root/);
    expect(() => service.assertEntryReference({ id: 'agency', name: 'Agency', steps }, 'final')).toThrow(/executable, nonterminal root/);
  });

  it('requires exactly one parent-owned continuation for sub-agencies and parallel containers', () => {
    const final = { id: 'final', name: 'Finalizado', stepKind: 'final', allowedNextStepIds: [] };
    expect(() =>
      service.validate({
        id: 'agency',
        name: 'Agency',
        entryStepId: 'sub',
        steps: [{ id: 'sub', name: 'Sub', subAgencyId: 'child', allowedNextStepIds: [] }, final],
      }),
    ).toThrow(/exactly one next station/);
    expect(() =>
      service.validate({
        id: 'agency',
        name: 'Agency',
        entryStepId: 'parallel',
        steps: [
          {
            id: 'parallel',
            name: 'Parallel',
            allowedNextStepIds: ['final'],
            parallelChildren: [{ id: 'branch', name: 'Branch', parentId: 'parallel', agentId: 'agent', allowedNextStepIds: ['final'] }],
          },
          final,
        ],
      }),
    ).toThrow(/cannot own workflow routes/);
    expect(
      service.validate({
        id: 'agency',
        name: 'Agency',
        entryStepId: 'sub',
        steps: [{ id: 'sub', name: 'Sub', subAgencyId: 'child', allowedNextStepIds: ['final'] }, final],
      }).entryStep?.id,
    ).toBe('sub');
  });
});
