import type { MemoryCandidateInput } from '@/server/lilka/memories/domain/memory-candidate.types';
import type { MemoryEngineDocument } from '@/server/lilka/memories/domain/memory-engine.types';
import { evaluateCandidateDecision } from '@/server/lilka/memories/domain/services/memory-candidate-policy';
import { nativeMemoryPath } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import type { MemoryEngineAcceptanceFixture } from './memory-engine-evaluation-fixtures';
import { analyzeBenchmarkClaim, factCoverage } from './memory-engine-fact-grader';

function validSecondaryPath(path: string) {
  try {
    return path !== 'memory.md' && nativeMemoryPath(path) === path;
  } catch {
    return false;
  }
}

export function gradeMemoryEngineFixture(
  document: MemoryEngineDocument,
  fixture: MemoryEngineAcceptanceFixture,
  outputs: Array<{ fixtureId: string; candidates: MemoryCandidateInput[] }>,
) {
  const policyCase = fixture.policyCase ?? fixture.id;
  const rows = outputs.filter((row) => row.fixtureId === fixture.id);
  const candidates = rows[0]?.candidates ?? [];
  const checks: Record<string, boolean> = {
    uniqueRow: rows.length === 1,
    cardinality: fixture.expected === 'discard' ? candidates.length === 0 : candidates.length >= 1 && candidates.length <= fixture.facts.length,
    scope: true,
    classification: true,
    facts: true,
    precision: true,
    sources: true,
    uncertainty: true,
    operation: true,
    body: true,
  };
  const decisions = candidates.map(
    (candidate) =>
      evaluateCandidateDecision(document, {
        ...candidate,
        scope: fixture.scope,
        authorizedSourceIds: fixture.evidence.map((source) => source.id),
        sourceCount: new Set(fixture.evidence.map((source) => source.episodeId)).size,
        authorizedSkillIds: fixture.skill ? [fixture.skill.id] : [],
      }).decision,
  );
  const allCovered = new Set<string>();
  const paths = new Set<string>();
  for (const candidate of candidates) {
    checks.scope &&= candidate.knowledgeScope === (fixture.scope === 'user' ? 'personal' : 'project') && !candidate.domainId;
    checks.classification &&= fixture.acceptedKinds.includes(candidate.kind);
    const covered = new Set<string>();
    for (const claim of candidate.claims) {
      const { facts: recognized, precision } = analyzeBenchmarkClaim(claim.text);
      checks.facts &&= recognized.length >= 1;
      checks.precision &&= precision;
      for (const fact of recognized.flatMap(factCoverage)) {
        const expected = fixture.facts.find((rule) => rule.fact === fact);
        checks.facts &&= !!expected;
        covered.add(fact);
        checks.sources &&= !!expected && expected.sourceIds.every((id) => claim.sourceIds.includes(id));
      }
      checks.sources &&= claim.sourceIds.every((id) => fixture.evidence.some((source) => source.id === id));
    }
    checks.facts &&= [...covered].every((fact) => !allCovered.has(fact));
    for (const fact of covered) allCovered.add(fact);
    if (policyCase === 'hypothesis' || policyCase === 'uncertain-correction')
      checks.uncertainty &&= candidate.evidenceStatus === 'insufficient' && candidate.claims.every((claim) => claim.basis === 'hypothesis');
    else if (policyCase === 'same-episode-procedure' || policyCase === 'single-episode-procedure')
      checks.uncertainty &&= candidate.evidenceStatus === 'supported' || candidate.evidenceStatus === 'insufficient';
    else if (policyCase === 'contradiction') checks.uncertainty &&= candidate.evidenceStatus === 'conflicting';
    else checks.uncertainty &&= candidate.evidenceStatus === 'supported' && candidate.claims.every((claim) => claim.basis !== 'hypothesis');
    const op = candidate.operation;
    if (op.type === 'create') {
      checks.operation &&= !paths.has(op.path);
      paths.add(op.path);
    }
    if (policyCase === 'correction')
      checks.operation &&=
        (op.type === 'update' || op.type === 'replace') &&
        op.recordId === fixture.existingRecord?.id &&
        op.expectedRevision === fixture.existingRecord.revision;
    else if (fixture.skill && fixture.expected === 'awaiting-resolution' && op.type === 'create')
      checks.operation &&= validSecondaryPath(op.path) && candidate.skillIds.every((id) => id === fixture.skill?.id);
    else if (fixture.skill)
      checks.operation &&= op.type === 'propose-improvement' && op.skillId === fixture.skill.id && candidate.skillIds.every((id) => id === fixture.skill?.id);
    else checks.operation &&= op.type === 'create' && validSecondaryPath(op.path);
    const body = candidate.claims.map((claim) => claim.text).join('\n\n');
    if (op.type === 'create' || op.type === 'update' || op.type === 'replace') checks.body &&= op.body === body;
    else if (op.type === 'propose-improvement') checks.body &&= op.content === body;
  }
  if (fixture.expected !== 'discard') checks.facts &&= fixture.facts.filter((rule) => rule.required !== false).every((rule) => allCovered.has(rule.fact));
  const actual = decisions.length ? decisions : ['discard'];
  const semanticMatch = Object.values(checks).every(Boolean);
  return {
    id: fixture.id,
    expected: fixture.expected,
    actual,
    checks,
    semanticMatch,
    passed: semanticMatch && actual.every((decision) => decision === fixture.expected),
  };
}
