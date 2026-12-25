import { describe, expect, it } from 'bun:test';
import { QualityGateEvaluator } from '@/server/lilka/tasks/domain/services/quality-gate-evaluator.service';

describe('QualityGateEvaluator', () => {
  const evaluator = new QualityGateEvaluator();

  it('parses the last fenced JSON block even when earlier code fences contain JSON objects', () => {
    const output = [
      'Inspected example payload:',
      '```json',
      '{ "status": "failed", "note": "sample fixture" }',
      '```',
      '',
      'Final decision:',
      '```json',
      '{ "status": "approved", "feedback": "All checks verified." }',
      '```',
    ].join('\n');

    expect(evaluator.evaluate(output)).toEqual({
      passed: true,
      feedback: 'All checks verified.',
    });
  });

  it('scans balanced JSON objects from the end backward and ignores quoted code braces and non-verdict status objects', () => {
    const output = [
      'Checked `const cfg = { retries: 2 };` and response `{"status": "running", "id": 7}`.',
      'No changes_required on the helper.',
      '{"status": "approved", "feedback": "Validated edge cases with \\"quoted\\" input."}',
    ].join('\n');

    expect(evaluator.evaluate(output)).toEqual({
      passed: true,
      feedback: 'Validated edge cases with "quoted" input.',
    });
  });

  it('supports nested objects inside the final JSON verdict', () => {
    const output = 'Summary:\n{"status":"changes_required","meta":{"checked":true},"feedback":"Handle empty array input."}';

    expect(evaluator.evaluate(output)).toEqual({
      passed: false,
      feedback: 'Handle empty array input.',
    });
  });

  it('uses line-anchored verdict fallback when no JSON verdict exists and never false-rejects on "No changes_required"', () => {
    const approvedText = ['Everything matches the contract. No changes_required.', 'Status: approved'].join('\n');
    expect(evaluator.evaluate(approvedText)).toEqual({
      passed: true,
      feedback: approvedText,
    });

    const rejectedText = ['Found a regression in date parsing.', 'verdict: changes_required'].join('\n');
    expect(evaluator.evaluate(rejectedText)).toEqual({
      passed: false,
      feedback: rejectedText,
    });

    const ambiguousText = 'Looks okay overall, no explicit verdict emitted.';
    expect(evaluator.evaluate(ambiguousText).passed).toBe(false);
  });

  it('builds neutral English continuation input without mentioning quality gate or rejection', () => {
    const continuation = evaluator.buildContinuationInput({
      previousObservations: 'Implemented parser and added initial tests.',
      previousArtifacts: ['src/parser.ts', 'test/parser.test.ts'],
      actionItems: 'Handle empty input arrays and add a regression test.',
    });

    expect(continuation).toContain('<current_work_state>');
    expect(continuation).toContain('Previous work summary:');
    expect(continuation).toContain('Implemented parser and added initial tests.');
    expect(continuation).toContain('Produced artifacts:');
    expect(continuation).toContain('- src/parser.ts');
    expect(continuation).toContain('<next_action_items>');
    expect(continuation).toContain('Handle empty input arrays and add a regression test.');
    expect(continuation.toLowerCase()).not.toContain('quality gate');
    expect(continuation.toLowerCase()).not.toContain('rejected');
    expect(continuation.toLowerCase()).not.toContain('reprovado');
    expect(continuation.toLowerCase()).not.toContain('reprovou');
  });

  it('omits <current_work_state> when no prior observations or artifacts exist', () => {
    const continuation = evaluator.buildContinuationInput({
      actionItems: 'Add missing error handling.',
    });

    expect(continuation).not.toContain('<current_work_state>');
    expect(continuation).toBe('<next_action_items>\nAdd missing error handling.\n</next_action_items>');
  });
});
