import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { DecisionClientContract, ExplorationDecisionModelDescriptor } from '@/server/lilka/exploration/domain/contracts/decision-client.contract';
import { DecisionExplorationEngineService } from '@/server/lilka/exploration/domain/services/decision-exploration-engine.service';
import { DossierBuilderService } from '@/server/lilka/exploration/domain/services/dossier-builder.service';
import { ExplorationStateBuilder } from '@/server/lilka/exploration/domain/services/exploration-state.builder';
import { ParameterSpaceCompiler } from '@/server/lilka/exploration/domain/services/parameter-space.compiler';
import { CodeIntelligenceExplorationPack } from '@/server/lilka/exploration/outbound/adapters/packs/code-intelligence-exploration.pack';
import { FilesystemExplorationPack } from '@/server/lilka/exploration/outbound/adapters/packs/filesystem-exploration.pack';
import { GitReviewExplorationPack } from '@/server/lilka/exploration/outbound/adapters/packs/git-review-exploration.pack';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type { DecisionAnswer } from '@/server/shared/types/decision-graph';

const execFileAsync = promisify(execFile);

const fakeModel: ExplorationDecisionModelDescriptor = {
  id: 'jev-test',
  name: 'jev-latest',
  providerName: 'typesafe',
  baseUrl: 'https://api.typesafe.ai/v1',
  contextWindow: 1_000_000,
};

describe('Filesystem + Code Intelligence + Git Review Packs Integration', () => {
  let repoDir = '';

  beforeEach(async () => {
    repoDir = await mkdtemp(join(tmpdir(), 'lilka-explore-repo-'));
    await mkdir(join(repoDir, 'src/payments'), { recursive: true });
    await mkdir(join(repoDir, 'src/utils'), { recursive: true });
    await writeFile(
      join(repoDir, 'src/payments/checkout.ts'),
      [
        'export async function chargeOrder(orderId: string, amount: number): Promise<boolean> {',
        '  if (amount <= 0) return false;',
        '  return Boolean(orderId);',
        '}',
        '',
      ].join('\n'),
    );
    await writeFile(join(repoDir, 'src/utils/logger.ts'), 'export function logInfo(msg: string): void { void msg; }\n');

    await execFileAsync('git', ['init'], { cwd: repoDir });
    await execFileAsync('git', ['config', 'user.email', 'test@lilka.local'], { cwd: repoDir });
    await execFileAsync('git', ['config', 'user.name', 'Lilka Test'], { cwd: repoDir });
    await execFileAsync('git', ['add', '.'], { cwd: repoDir });
    await execFileAsync('git', ['commit', '-m', 'Initial commit'], { cwd: repoDir });

    // Introduce an unstaged buggy change (empty catch block swallowing payment errors)
    await writeFile(
      join(repoDir, 'src/payments/checkout.ts'),
      [
        'import { logInfo } from "../utils/logger";',
        '',
        'export async function chargeOrder(orderId: string, amount: number): Promise<boolean> {',
        '  try {',
        '    if (amount <= 0) throw new Error("InvalidAmountError");',
        '    logInfo(orderId);',
        '    return true;',
        '  } catch {}',
        '  return true;',
        '}',
        '',
      ].join('\n'),
    );
  });

  afterEach(async () => {
    if (repoDir) await rm(repoDir, { recursive: true, force: true });
  });

  test('navigates real git diff hunks, scans AST bug patterns, extracts symbols, and emits calibrated review finding', async () => {
    const noopLogger = { debug() {}, info() {}, warn() {}, error() {} };
    const fileValidator = new FileValidationService(noopLogger as never);
    const fsPack = new FilesystemExplorationPack(fileValidator);
    const codePack = new CodeIntelligenceExplorationPack(fileValidator);
    const gitPack = new GitReviewExplorationPack(fileValidator);

    const plannedTools = ['git_diff_catalog', 'git_inspect_hunks', 'code_ast_bug_patterns', 'code_extract_symbols', 'review_triage_evidence'];
    let toolCursor = 0;

    const paramMatchers: Record<string, (o: { id: string; description: string }) => boolean> = {
      'p:target': (o) => o.description.toLowerCase().includes('working tree'),
      'p:bugClass': (o) => o.description.toLowerCase().includes('empty catch'),
      'p:path': (o) => o.description.includes('checkout.ts'),
      'p:evidenceId': (o) => o.description.includes('code_ast_bug_patterns'),
    };
    const fixedChoices: Record<string, DecisionAnswer> = {
      triage_category: { kind: 'choice', selectedId: 'error_handling', confidence: 0.94 },
      triage_severity: { kind: 'choice', selectedId: 'high', confidence: 0.9 },
    };

    const answerChoice = (q: Extract<Parameters<DecisionClientContract['askMany']>[0]['questions'][number], { kind: 'choice' }>): DecisionAnswer => {
      if (fixedChoices[q.id]) return fixedChoices[q.id];
      if (q.id === 'q_tool') {
        const desired = plannedTools[toolCursor++];
        const match = desired ? q.options.find((opt) => opt.description.includes(desired)) : q.options.find((opt) => opt.id === 'finish_exploration');
        return { kind: 'choice', selectedId: (match ?? q.options[0]).id, confidence: 0.9 };
      }
      const matcher = paramMatchers[q.id];
      const matched = matcher ? (q.options.find(matcher) ?? q.options[0]) : q.options[0];
      return { kind: 'choice', selectedId: matched.id, confidence: matcher ? 0.95 : 0.8 };
    };

    const answerNoul = (id: string, shouldStopNow: boolean): DecisionAnswer => {
      if (id === 'q_stop') return { kind: 'noul', probabilityTrue: shouldStopNow ? 0.95 : 0.1 };
      return { kind: 'noul', probabilityTrue: id === 'triage_actionable' ? 0.96 : 0.7 };
    };

    const oracle: DecisionClientContract = {
      askMany: async ({ questions }) => {
        const shouldStopNow = toolCursor >= plannedTools.length;
        const answers: Record<string, DecisionAnswer> = {};
        for (const q of questions) {
          if (q.kind === 'score') answers[q.id] = { kind: 'score', expected: 3.5, confidence: 0.9, probabilities: { '3': 0.5, '4': 0.5 } };
          else if (q.kind === 'noul') answers[q.id] = answerNoul(q.id, shouldStopNow);
          else answers[q.id] = answerChoice(q);
        }
        return { answers, durationMs: 2 };
      },
    };

    const engine = new DecisionExplorationEngineService(oracle, new ParameterSpaceCompiler(), new ExplorationStateBuilder(), new DossierBuilderService());

    const dossier = await engine.run({
      objective: 'Review the unstaged git diff in checkout and detect swallowed error bugs',
      model: fakeModel,
      packs: [fsPack, codePack, gitPack],
      workspaceRoot: repoDir,
      beamWidth: 2,
      budget: { maxSteps: 10, maxProviderCalls: 25 },
    });

    expect(dossier.status).toBe('completed');
    expect(dossier.evidence.some((e) => e.toolId === 'git_diff_catalog' && e.summary.includes('1 hunk'))).toBe(true);
    expect(dossier.evidence.some((e) => e.toolId === 'git_inspect_hunks' && e.excerpt.includes('catch {}'))).toBe(true);
    expect(dossier.evidence.some((e) => e.toolId === 'code_ast_bug_patterns' && e.excerpt.includes('Empty catch block'))).toBe(true);
    expect(dossier.evidence.some((e) => e.toolId === 'code_extract_symbols' && e.excerpt.includes('chargeOrder'))).toBe(true);
    expect(dossier.findings).toHaveLength(1);
    expect(dossier.findings[0]?.category).toBe('error_handling');
    expect(dossier.findings[0]?.severity).toBe('high');
    expect(dossier.findings[0]?.citations.some((c) => c.ref.includes('src/payments/checkout.ts'))).toBe(true);
  });
});
