import type { MemoryCandidateInput } from '../memory-candidate.types';
import type { MemoryEngineDocument } from '../memory-engine.types';
export interface MemoryCandidatePolicyFixture {
  scope: 'user' | 'project';
  knowledgeScope?: 'personal' | 'project';
  domainId?: string;
  evidenceStatus?: 'supported' | 'conflicting' | 'insufficient';
  kind: MemoryCandidateInput['kind'];
  claims: MemoryCandidateInput['claims'];
  operation: MemoryCandidateInput['operation'];
  skillIds?: string[];
  authorizedSourceIds: string[];
  authorizedSkillIds?: string[];
  sourceCount?: number;
}
/** Registered runtime rule, also used by isolated evaluation. Prompts cannot
 * turn unsupported or hypothetical assertions into confirmed knowledge. */
export function evaluateCandidateDecision(document: MemoryEngineDocument, fixture: MemoryCandidatePolicyFixture) {
  const reply = (decision: 'consolidate' | 'discard' | 'awaiting-resolution' | 'propose-improvement', reason: string) => ({ decision, reason });
  if (fixture.operation.type === 'discard') return reply('discard', 'explicit-discard');
  if (fixture.scope === 'project' && fixture.knowledgeScope === 'personal') return reply('discard', 'personal-knowledge-outside-project-memory');
  if (fixture.scope === 'user' && (fixture.kind === 'procedure' || fixture.domainId || fixture.knowledgeScope === 'project'))
    return reply('discard', 'project-knowledge-outside-user-memory');
  if (fixture.evidenceStatus && fixture.evidenceStatus !== 'supported')
    return reply('awaiting-resolution', fixture.evidenceStatus === 'conflicting' ? 'conflicting-evidence' : 'insufficient-evidence');
  if (fixture.kind === 'correction' && fixture.operation.type !== 'update' && fixture.operation.type !== 'replace')
    return reply('awaiting-resolution', 'correction-requires-observed-record');
  if (!fixture.claims.length) return reply('discard', 'no-learning');
  if (fixture.claims.some((claim) => !claim.sourceIds.length || claim.sourceIds.some((id) => !fixture.authorizedSourceIds.includes(id))))
    return reply('awaiting-resolution', 'unsupported-source');
  if (fixture.claims.some((claim) => claim.basis === 'hypothesis')) return reply('awaiting-resolution', 'hypothesis-is-not-fact');
  if (fixture.claims.some((claim) => new Set(claim.sourceIds).size < document.selection.minimumSources))
    return reply('awaiting-resolution', 'insufficient-source-support');
  if (fixture.scope === 'user' && !document.selection.personalKnowledge && (fixture.kind === 'context' || fixture.kind === 'procedure'))
    return reply('discard', 'project-knowledge-outside-personal-selection');
  if (fixture.scope === 'user' && ((fixture.skillIds?.length ?? 0) > 0 || fixture.operation.type === 'propose-improvement'))
    return reply('awaiting-resolution', 'project-skill-only');
  if (fixture.skillIds?.some((id) => !fixture.authorizedSkillIds?.includes(id))) return reply('awaiting-resolution', 'unowned-skill');
  const supportedBody = fixture.claims.map((claim) => claim.text).join('\n\n');
  if (
    ('body' in fixture.operation && fixture.operation.body !== supportedBody) ||
    (fixture.operation.type === 'propose-improvement' && fixture.operation.content !== supportedBody)
  )
    return reply('awaiting-resolution', 'body-requires-supported-claims-only');
  if (fixture.scope === 'project' && fixture.kind === 'procedure' && fixture.operation.type !== 'propose-improvement')
    return reply('awaiting-resolution', 'procedure-requires-project-skill-proposal');
  if (fixture.operation.type === 'propose-improvement') {
    if (!fixture.authorizedSkillIds?.includes(fixture.operation.skillId)) return reply('awaiting-resolution', 'unowned-skill');
    // A single observed episode may be useful context, but never a universal procedure.
    if (
      fixture.kind !== 'procedure' ||
      new Set(fixture.claims.flatMap((claim) => claim.sourceIds)).size < Math.max(2, document.selection.minimumSources) ||
      (fixture.sourceCount !== undefined && fixture.sourceCount < Math.max(2, document.selection.minimumSources))
    )
      return reply('awaiting-resolution', 'procedure-needs-independent-support');
    return reply('propose-improvement', 'supported-project-procedure');
  }
  return reply('consolidate', 'supported-learning');
}
