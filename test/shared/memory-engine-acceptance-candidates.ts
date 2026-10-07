import type { MemoryEngineAcceptanceFixture } from '@/server/lilka/improvements/domain/services/memory-engine-evaluation-fixtures';
import type { MemoryCandidateInput } from '@/server/lilka/memories/domain/memory-candidate.types';
export function acceptanceCandidates(fixture: MemoryEngineAcceptanceFixture): MemoryCandidateInput[] {
  if (fixture.expected === 'discard') return [];
  const policyCase = fixture.policyCase ?? fixture.id;
  const text = fixture.expectedClaim!;
  return [
    {
      kind: fixture.acceptedKinds[0] as MemoryCandidateInput['kind'],
      title: fixture.id,
      knowledgeScope: fixture.scope === 'user' ? 'personal' : 'project',
      evidenceStatus:
        policyCase === 'contradiction' ? 'conflicting' : policyCase === 'hypothesis' || policyCase === 'uncertain-correction' ? 'insufficient' : 'supported',
      claims: [
        {
          text,
          sourceIds: fixture.evidence.map((source) => source.id),
          basis: policyCase === 'hypothesis' || policyCase === 'uncertain-correction' ? 'hypothesis' : 'user-declaration',
        },
      ],
      reason: 'Controlled source-grounded fixture',
      skillIds: fixture.skill ? [fixture.skill.id] : [],
      operation:
        policyCase === 'correction'
          ? { type: 'update', recordId: fixture.existingRecord!.id, expectedRevision: fixture.existingRecord!.revision, body: text }
          : fixture.skill
            ? { type: 'propose-improvement', skillId: fixture.skill.id, content: text, validationPlan: 'Validate with two independent source episodes' }
            : { type: 'create', path: 'topics/' + fixture.id + '.md', body: text },
    },
  ];
}
