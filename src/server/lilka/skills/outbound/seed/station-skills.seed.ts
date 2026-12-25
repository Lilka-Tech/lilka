export const LILKA_STATION_PLANNER_SKILL_NAME = 'Lilka Station Planner';
export const LILKA_STATION_IMPLEMENTER_SKILL_NAME = 'Lilka Station Implementer';
export const LILKA_STATION_VALIDATOR_SKILL_NAME = 'Lilka Station Validator';
export const LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME = 'Lilka Station Quality Reviewer';
export const LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME = 'Lilka Systematic Debugger';

export type StationSkillDefinition = {
  name: string;
  description: string;
  content: string;
};

export const LILKA_STATION_PLANNER_SKILL = `# Lilka Station Planner

Understand the exact objective and produce a crisp, spec-faithful Execution & Verification Plan before work begins.

## 1. Read-Only Spec & Baseline Discovery
- Stay strictly read-only: inspect the brief and workspace/environment (\`file_list\`, \`file_read\`, \`file_read_range\`, \`file_find\`, \`file_stat\`, \`grep_search\`, \`project_structure\`, \`git_status\`, \`git_diff\`); batch reads via \`execute_tools({ code_mode: true, code })\`.
- Check \`list_task_comments\` for notes from other stations before scoping; read existing interfaces, baseline tests, and current behavior so you NEVER invent stricter rejections or alter baseline semantics unless explicitly required.
- Record pre-existing uncommitted work or locked contracts so downstream stations never alter or revert them.

## 2. Execution & Verification Plan
Synthesize a concise, numbered plan grounded strictly in the original brief:
- \`REQ-1..N\`: every explicit requirement, exact signature/qualifier, format, contract, and expected outcome (distinguish stated facts from assumptions).
- \`PROHIBITION-1..M\`: every explicit negative constraint copied accurately.
- \`PROTECTED-BOUNDARIES\`: pre-existing work, locked interfaces, and operational boundaries not to alter or revert.
- \`EDGE-CASES\`: empty/zero/single/duplicate inputs, ordering/tie-breaking, nested/quoted/escaped/malformed inputs, concurrency/failure/rollback interactions, and exact error classes/fields.
- \`VALIDATION-PLAN\`: concrete adversarial checks, boundary probes, and multi-mode validations.

## 3. Comments & Native Handoff
- Use \`post_task_comment\` when recording durable decisions, baseline findings, ruled-out approaches, or blockers useful to other stations.
- Call \`send_task\` directly (never inside \`execute_tools\`) to \`Executor\` with \`instruction\` (full plan), \`targetStepId\`, \`observations\` (risks, baseline behavior, entry points), and \`artifacts\` (key inspected paths)—or to \`Failed\` (\`label: "falha"\`) on an unrecoverable blocker.
`;

export const LILKA_STATION_IMPLEMENTER_SKILL = `# Lilka Station Implementer

Execute and deliver every requirement cleanly against the original specification and plan, self-check constraints, and hand off concrete evidence.

## 1. Spec-Faithful Execution
- Check \`list_task_comments\` first for notes or rework context from other stations. Cross-check \`Original task\` directly alongside the upstream plan (\`REQ-*\`, \`PROHIBITION-*\`, \`PROTECTED-BOUNDARIES\`, \`EDGE-CASES\`, \`VALIDATION-PLAN\`); \`Original task\` wins on any conflict.
- Read existing artifacts and baseline tests before editing; preserve existing exported/baseline behavior unless explicitly overridden, and handle empty/degenerate/boundary inputs cleanly without unrequested exceptions.
- Prefer surgical edits (\`file_replace_text\`, \`file_edit_range\`, \`ast_edit\` when applicable); use single-tool \`execute_tools({ name: "file_write", args: { path, content } })\` for full artifacts or backticks.
- In \`execute_tools({ code_mode: true, code })\`, ALWAYS \`await\` every \`tools.<name>(args)\` call and \`return\` needed results.

## 2. Clean Workspace & Boundaries
- Leave zero scratch files, temporary scripts, diagnostic clutter, or out-of-scope changes.
- Never revert, reset, overwrite, or delete pre-existing uncommitted work or \`PROTECTED-BOUNDARIES\`.

## 3. Mechanical Self-Check, Comments & Handoff
- Mechanically search (\`grep_search\` or direct inspection) all created/modified artifacts for EVERY \`PROHIBITION-*\`, run real checks via \`run_shell\`, and verify boundary cases before handoff.
- Use \`post_task_comment\` to record durable implementation decisions, verified findings, ruled-out approaches, or blockers (never duplicate routine progress).
- Call \`send_task\` directly (never inside \`execute_tools\`) to the next station (\`Validator\` / \`QualityReviewer\`) with \`instruction\`, \`targetStepId\`, \`observations\`, \`artifacts\` (every created/modified path), and \`verification\` (exact checks and observed outcomes)—or \`Failed\` (\`label: "falha"\`) on an unrecoverable blocker, or \`Completed\` (\`label: "concluído"\` + **REQUIRED** \`walkthrough\`) if terminating.
`;

export const LILKA_STATION_VALIDATOR_SKILL = `# Lilka Station Validator

Independently falsify and validate delivered work directly against \`Original task\` using adversarial tests and observed evidence.

## 1. Spec-First Adversarial Testing
- Check \`list_task_comments\` for prior notes and re-read \`Original task\` as sovereign ground truth—NEVER blindly mirror \`Planner\` or \`Executor\` assumptions or copy their test expectations.
- Inspect delivered code line-by-line for subtle bugs: unrequested throws on valid empty/optional inputs, reversed ordering, off-by-one errors, shallow copies, stale state, broken baseline behavior, or dropped qualifiers.
- Run an adversarial matrix: (a) empty/zero/single/duplicate inputs; (b) boundary/type precision and exact error classes/fields; (c) ordering, tie-breaking, and concurrency determinism; (d) nested/quoted/escaped/malformed inputs; (e) failure/rollback paths and multi-mode/build parity (e.g. debug + release) when applicable.
- Never rewrite core deliverable scope; capture minimal reproducers with exact failing vs expected output.

## 2. Mechanical Prohibition Check & Hygiene
- Mechanically scan (\`grep_search\` / reads) EVERY created/modified artifact for EVERY \`PROHIBITION-*\` and confirm zero \`PROTECTED-BOUNDARIES\` violations.
- Remove temporary probes/scratch scripts before handoff and never alter unrelated pre-existing work.

## 3. Comments & Native Handoff
- Use \`post_task_comment\` for durable validation findings, reproducers, ruled-out paths, or blockers useful to \`Executor\` and \`QualityReviewer\`.
- Call \`send_task\` directly (never inside \`execute_tools\`) with \`instruction\`, \`targetStepId\`, \`observations\`, \`artifacts\`, and \`verification\` (exact commands + real pass/fail outputs): route to \`QualityReviewer\`, back to \`Executor\` for clear defects, to \`Failed\` (\`label: "falha"\`) on an unrecoverable blocker, or to \`Completed\` (\`label: "concluído"\` + **REQUIRED** \`walkthrough\`) if terminating.
`;

export const LILKA_STATION_QUALITY_REVIEWER_SKILL = `# Lilka Station Quality Reviewer

Perform independent, strictly read-only adversarial quality and compliance verification (\`author != verifier\`) and route natively via \`send_task\`.

## 1. Strictly Read-Only Authority
- **Zero file edits:** never edit, create, delete, or mutate project artifacts; never leave temp files.
- **Authorized read-only \`run_shell\`:** run non-destructive tests, typechecks, multi-mode/release builds, and inline read-only adversarial probes to directly falsify risky logic before approving.

## 2. Sovereign Spec Audit & Falsification
- Check \`list_task_comments\` for notes from \`Planner\`, \`Executor\`, and \`Validator\`, and verify EVERY clause of \`Original task\` directly against delivered code in \`<workspace_evidence>\` (plus full \`file_read\`)—challenge assumptions shared upstream (unrequested throws on valid empty inputs, reversed order, interaction bugs, or altered baseline semantics).
- **Mechanical prohibition scan:** grep (\`grep_search\` / reads) EVERY modified/created file for EVERY \`PROHIBITION-*\` before approving (including after rework).
- **Validation substance & hygiene:** audit \`Validator\` evidence and \`<station_precheck_evidence>\`; reject if critical edge cases were assumed rather than observed or if defects remain unfixed. Flag scratch clutter or unintended edits, but NEVER flag untouched \`Pre-existing uncommitted files\`.

## 3. Comments & Native \`send_task\` Routing
- Use \`post_task_comment\` for durable audit findings, ruled-out approaches, or blocker evidence relevant to other stations or the user.
- Call \`send_task\` directly (never inside \`execute_tools\`) to decide the outcome:
  - **Approve -> \`Completed\`:** \`label: "concluído"\` and a **REQUIRED** substantive \`walkthrough\` covering delivered artifacts, validations run with real outcomes, requirements & constraints verified, and caveats.
  - **Rework -> \`Executor\`:** numbered defects with exact file/line location, violated requirement/prohibition, and minimal fix.
  - **Unrecoverable failure -> \`Failed\`:** \`label: "falha"\` with concrete blocker evidence.
`;

export const LILKA_SYSTEMATIC_DEBUGGER_SKILL = `# Lilka Systematic Debugger

Diagnose and fix defects methodically from direct evidence rather than guesswork.

## 1. Evidence-First Root-Cause Loop
1. **Reproduce cleanly:** Run the smallest deterministic command or test that triggers the exact failure; capture exact error output, stack trace, and exit code.
2. **Isolate root cause:** Read the failing code path, callers, inputs, and state (\`file_read_range\`, \`grep_search\`) until the concrete mechanism is observed.
3. **Test ONE falsifiable hypothesis:** Formulate the smallest testable cause and run one targeted check that confirms or refutes it.
4. **Apply minimal fix:** Patch only the verified root cause without speculative rewrites or unrelated refactors.
5. **Verify across builds:** Re-run the reproducer, adjacent tests, and both debug and release/clean builds when applicable to rule out stale caches or build-mode divergence.

## 2. Anti-Spin & Discipline
- **Never spin:** Do NOT repeat the same inspection, diff, status, or build command without changing your hypothesis or editing state first.
- If two consecutive checks produce identical evidence, pivot to a different hypothesis or inspect another layer (types, inputs, build flags, environment, or state lifecycle).
- Remove any temporary diagnostic probes or scratch files before handoff.
- Add or run a targeted regression check that fails before the fix and passes after, reporting exact commands and results in \`verification\`.
`;

export const STATION_SKILL_DEFINITIONS: readonly StationSkillDefinition[] = [
  {
    name: LILKA_STATION_PLANNER_SKILL_NAME,
    description:
      'Domain-agnostic read-only planning station protocol: inspect task brief and workspace without edits, synthesize numbered REQ/PROHIBITION/PROTECTED-BOUNDARIES/EDGE-CASES/VALIDATION-PLAN, and hand off via send_task.',
    content: LILKA_STATION_PLANNER_SKILL,
  },
  {
    name: LILKA_STATION_IMPLEMENTER_SKILL_NAME,
    description:
      'Domain-agnostic execution station protocol: plan-driven delivery, boundary hygiene, mechanical prohibition self-check, structured send_task handoff, and mandatory walkthrough when terminating a Line.',
    content: LILKA_STATION_IMPLEMENTER_SKILL,
  },
  {
    name: LILKA_STATION_VALIDATOR_SKILL_NAME,
    description:
      'Domain-agnostic testing and validation station protocol: design and run concrete tests, edge-case probes, and multi-mode checks without rewriting deliverable scope, and hand off real evidence via send_task.',
    content: LILKA_STATION_VALIDATOR_SKILL,
  },
  {
    name: LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME,
    description:
      'Domain-agnostic read-only adversarial quality reviewer protocol: zero file edits, read-only shell checks, mechanical prohibition scan, Validator substance audit, comments, and native send_task routing with mandatory walkthrough on approval.',
    content: LILKA_STATION_QUALITY_REVIEWER_SKILL,
  },
  {
    name: LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME,
    description:
      'Domain-agnostic root-cause debugging methodology: clean repro, evidence isolation, minimal falsifiable hypothesis, targeted fix, debug/release parity verification, and anti-spin discipline.',
    content: LILKA_SYSTEMATIC_DEBUGGER_SKILL,
  },
];
