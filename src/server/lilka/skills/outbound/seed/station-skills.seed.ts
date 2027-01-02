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

Stay read-only. Check \`<line_context>\` for your planning scope and who owns subsequent decisions. Read the brief, \`list_task_comments\` and actual inputs. Identify the audience, expected result, current behavior and what must remain intact. Separate observations from assumptions.

1. Inspect the smallest representative example and the affected dependencies. For code, trace the relevant paths and baseline tests. For creative work, inspect the brief, source material and delivery constraints.
2. Map the work in dependency order. For each step name the owner, inputs, decision and output. Mark decisions that need human input before production. Explain which assumption would change the plan.
3. Make the plan verifiable:
   - \`REQ-1..N\`: preserve every explicit requirement and its qualifiers. For each, specify a concrete scenario, expected outcome and observable evidence.
   - \`PROHIBITION-1..M\` and \`PROTECTED-BOUNDARIES\`: record forbidden changes, existing work and locked contracts.
   - \`EDGE-CASES\` and \`VALIDATION-PLAN\`: include a realistic failure, how to detect it, who fixes it and which checks must run again on the final artifact.

Do not invent missing acceptance thresholds. Route a blocking decision to a permitted owner or report the blocker. In a normal routing station, call \`send_task\` directly with the allowed \`targetStepId\`, plan in \`instruction\`, risks in \`observations\` and source references in \`artifacts\`. In a parallel branch, return the plan to the parent.
`;

export const LILKA_STATION_IMPLEMENTER_SKILL = `# Lilka Station Implementer

Use \`<line_context>\` to identify your assigned output and the next owner. Compare the brief, incoming plan and \`list_task_comments\` with the inputs. Preserve explicit constraints and pre-existing work. When the plan contradicts the brief, follow the brief; escalate choices owned by another station.

1. Produce the assigned output, not an adjacent improvement. Keep the source editable and preserve unrelated changes. On rework, reproduce the reported failure on the identified version first.
2. Check the deliverable against each assigned requirement. Inspect every changed artifact for prohibited changes. Run the relevant checks yourself, including the failure case. Use actual outputs, not an intended result or a successful command alone.
3. Identify the exact version handed off. For example, name the changed files and revision, or the exported media file and settings. Remove only your own temporary probes. State which prior checks a correction invalidated.

In a normal station, call \`send_task\` directly with \`targetStepId\` set to the allowed next owner, \`instruction\` describing what to verify, \`artifacts\` listing outputs, \`observations\` for unresolved risks and \`verification\` for checks and results. Do not skip required validation or review. In a parallel branch, return only your result and evidence for the parent to combine. Producing an artifact does not authorize publishing it.
`;

export const LILKA_STATION_VALIDATOR_SKILL = `# Lilka Station Validator

Check \`<line_context>\` for your validation boundary and who owns repairs. Read the brief, acceptance criteria and \`list_task_comments\`. Identify the exact version to test. Derive expected results independently before comparing them with the producer's claims. A passing self-check is a lead, not your verdict.

1. Exercise the delivered result as its intended user would. Check a representative success, the most consequential failure and boundaries implied by the brief. For code, include regressions in affected consumers. For media, inspect the exported file, not just the editing timeline.
2. For each criterion record the input or action, expected result, observed result and evidence. Check prohibitions and protected work too. Distinguish pass, fail and not tested. Missing access or an unreadable artifact is not a pass.
3. On failure, isolate the smallest reproducer with a path, timestamp or other precise location. Do not repair the deliverable or weaken the expectation. After a correction, repeat the reproduction and all affected checks on the new version.

In a normal routing station, call \`send_task\` directly with the permitted \`targetStepId\`, next action in \`instruction\`, versioned \`artifacts\` and actual outcomes in \`verification\`. Return defects to the responsible owner, route a verified result to review, or report a blocker when proof is unavailable. In a parallel branch, return your evidence to the parent. Remove only temporary probes you created.
`;

export const LILKA_STATION_QUALITY_REVIEWER_SKILL = `# Lilka Station Quality Reviewer

Stay independent and read-only. Check \`<line_context>\` for your decision, return routes and any further approval owner. Never edit artifacts, tests or expected outcomes. Read the brief, \`list_task_comments\`, the delivered version and actual validation evidence. A preview or \`<station_precheck_evidence>\` may be incomplete.

1. Inspect the result itself. Check each requirement, prohibition and protected boundary. Distinguish pre-existing work from introduced changes. Look for a plausible defect that both the producer and validator could have missed.
2. Check whether the evidence covers the right version, environment and failure cases. Use non-mutating probes when permitted. Require missing checks or revalidation after changes; do not approve from a summary alone.
3. For rework, give the owner a precise location, violated criterion, observed effect and what would prove the correction. On success, summarize the artifact, checks and real outcomes, verified constraints and remaining limitations in \`walkthrough\`.

Follow the runtime mode:
- Normal station: call \`send_task\` directly with \`instruction\` and an allowed \`targetStepId\`. Route to the next required check, the repair owner, or a terminal if permitted. For \`Completed\` include \`label: "concluído"\` and \`walkthrough\`; for \`Failed\` use \`label: "falha"\` and blocker evidence.
- \`quality_gate\`: return only JSON with \`status\` (\`approved\` or \`changes_required\`) and \`feedback\`; include \`walkthrough\` on approval. Do not call \`send_task\`.
- Parallel branch: return the review and evidence to the parent without routing.
`;

export const LILKA_SYSTEMATIC_DEBUGGER_SKILL = `# Lilka Systematic Debugger

Establish whether the request is diagnosis only or includes a fix. Record expected versus actual behavior, relevant inputs, version and environment. Preserve the original failing evidence and any unrelated work.

1. Reproduce with the smallest representative case. For intermittent failures, keep conditions comparable and record attempts and failure frequency. A clean rerun does not disprove a prior failure.
2. Trace the input through the relevant stages. Find the first point where the observed state diverges from the expected one. Compare with a known-good case.
3. State one proposed cause and a result that would disprove it. Change one factor at a time. If a check adds no evidence, test another explanation or inspect the adjacent boundary instead of repeating it blindly.
4. For diagnosis only, stop with the mechanism, evidence, remaining uncertainty and recommended correction. If blocked, identify the missing observation that would distinguish the remaining causes.
5. When a fix is authorized, change only the confirmed cause. Run the original reproducer, a targeted regression check and affected neighboring cases under comparable conditions. Check relevant build modes if they affect the symptom.

Remove only your own probes. Report what failed before and what happened after. When attached to a station, include this evidence in its normal handoff or verdict; do not assume another station's authority.
`;

export const STATION_SKILL_DEFINITIONS: readonly StationSkillDefinition[] = [
  {
    name: LILKA_STATION_PLANNER_SKILL_NAME,
    description:
      'Use when a station must turn a brief and the current baseline into a plan with testable acceptance criteria, without changing the deliverable.',
    content: LILKA_STATION_PLANNER_SKILL,
  },
  {
    name: LILKA_STATION_IMPLEMENTER_SKILL_NAME,
    description: 'Use when a station owns producing or correcting a deliverable against an agreed plan and acceptance criteria.',
    content: LILKA_STATION_IMPLEMENTER_SKILL,
  },
  {
    name: LILKA_STATION_VALIDATOR_SKILL_NAME,
    description: 'Use when a station must independently test the delivered artifact against the original requirements and report reproducible failures.',
    content: LILKA_STATION_VALIDATOR_SKILL,
  },
  {
    name: LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME,
    description: 'Use when an independent read-only reviewer must decide if the final artifact and its evidence meet the brief or require rework.',
    content: LILKA_STATION_QUALITY_REVIEWER_SKILL,
  },
  {
    name: LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME,
    description: 'Use when a failure needs a reproducible explanation or a verified root-cause fix, including intermittent failures.',
    content: LILKA_SYSTEMATIC_DEBUGGER_SKILL,
  },
];
