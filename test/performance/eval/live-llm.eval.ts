// Live-LLM eval scaffolding (OPT-IN, disabled by default).
//
// The deterministic eval suite covers pure evaluators. The genuinely
// model-backed surfaces — memory extraction (MemoryExtractionEvaluatorService),
// memory consolidation, and any "LLM-as-judge" quality gate — cannot be scored
// deterministically. This file is the intended home for those evals and stays
// INERT unless explicitly enabled, so it never spends tokens or hits a provider
// during a normal harness run.
//
// Enable with:
//   LILKA_EVAL_LIVE=true bun test/performance/eval/live-llm.eval.ts
//
// Design intent (implement against real contracts when wiring a live model):
//   * Build the in-memory app (macro-harness) with the memories + providers
//     modules and seed a configured Memory Manager model.
//   * Feed a golden set of conversations with expected memory outcomes
//     (should-extract vs should-skip, expected scope).
//   * Score with scoreClassification (extracted/skipped) + a rubric on the
//     produced changes. Because model output is nondeterministic, use a pass
//     threshold (e.g. 0.8) and run N repeats to report variance, not a single
//     pass/fail.
//   * Record token usage / latency per case so eval cost is visible.
//
// Keeping this as documented scaffolding (rather than a stub that silently
// passes) makes the boundary explicit: deterministic evals gate CI; live evals
// are a manual, budgeted activity.

import { parseArgs } from '../lib/args.mjs';

const args = parseArgs();
const enabled = process.env.LILKA_EVAL_LIVE === 'true' || args.has('live');

if (!enabled) {
  process.stdout.write(
    [
      '\n=== Live-LLM evals: SKIPPED ===',
      'This suite is opt-in. It requires a configured Memory Manager model and will',
      'spend provider tokens. Enable with:',
      '  LILKA_EVAL_LIVE=true bun test/performance/eval/live-llm.eval.ts',
      '',
      'See the file header for the intended scoring design (golden conversations,',
      'classification + rubric, N-repeat variance, token/latency accounting).',
      '',
    ].join('\n'),
  );
  process.exit(0);
}

// --- Live path (only runs when explicitly enabled) ---------------------------
// Intentionally not wired to a provider here: wiring requires a real model
// configuration and budget owned by the operator. The steps below are the
// checklist to implement when enabling live evals in a controlled environment.
process.stdout.write(
  [
    '\n=== Live-LLM evals: ENABLED ===',
    'Live eval execution is not wired by default to avoid unattended token spend.',
    'To implement: boot the memories + providers modules via macro-harness, seed a',
    'Memory Manager model, load a golden conversation dataset, invoke',
    'MemoryExtractionEvaluatorService.evaluateConversation, and score the produced',
    'changes with lib/eval-runner (classification + safety on scope ownership).',
    '',
  ].join('\n'),
);
process.exit(2);
