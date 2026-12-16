export const MEMORY_EXTRACTION_AGENCY_NAME = 'Memory Extraction';
export const SELF_IMPROVEMENT_AGENCY_NAME = 'Self Improvement';
export const MEMORY_EXTRACTION_AGENCY_ID = '00000000-0000-4000-8000-000000000101';
export const SELF_IMPROVEMENT_AGENCY_ID = '00000000-0000-4000-8000-000000000102';

export const NOTIFICATION_STEP_NAME = 'Inbox notification';

export const MEMORY_REVIEW_STEP_DESCRIPTION = `Read the current task's immutable trigger source. Inspect only that user-selected source and its server-fixed USER or PROJECT scope. Classify durable source-grounded knowledge to retain in native memory or mark it as a no-op. This classification stage is read-only: absence of write tools here is intentional, not evidence that the USER or PROJECT destination is read-only or that the later stage cannot write. Hand off the source-grounded classification, not a claim about later-stage capabilities.`;

export const MEMORY_EXTRACT_STEP_DESCRIPTION = `Update native memory with only concise, current operational knowledge from the classified evidence. Inspect the exact server-fixed store before writing. Never copy exhaustive source material or choose a different scope. Discover the current operational-stage schemas: the preceding classification stage intentionally has no write capability, and its catalog or prose does not describe your current tools. Use this stage's server-returned tool access, not an earlier claim that the whole scope is read-only.`;

export const SELF_IMPROVEMENT_EVIDENCE_STEP_DESCRIPTION = `Review only authorized conversations and completed tasks for successful reusable procedures, explicitly taught methods, user corrections, and failed or retried line executions. Distinguish user instructions, agent actions and verified outcomes. A complete method explicitly taught once can qualify; a profession, praise or an isolated execution alone cannot. For each candidate, capture source evidence, domain, activity, authorized scope, durable target surface, expected validation and risk; establish root cause only for failure-driven candidates and do not invent it. Reject speculative, secret-bearing or task-only candidates. Facts and preferences remain in the separate memory-curation flow. Do not edit files, skills, prompts, lines, or triggers in this station.`;

export const SELF_IMPROVEMENT_WORKSPACE_STEP_DESCRIPTION = `For each accepted candidate, inspect the live workspace before deciding where it belongs. Apply the AGENTS.md hierarchy deliberately: global AGENTS.md only for stable cross-project behavior, nearest project AGENTS.md for project routing, existing project guides as sources for reusable skills without copying them wholesale, and dated docs/agent-notes for volatile findings. Durable working methods belong in focused domain skills; facts and preferences belong in memory. Confirm the relevant source, worktree state, and existing documentation. Return a classified change plan or a no-op with evidence.`;

export const SELF_IMPROVEMENT_SKILL_STEP_DESCRIPTION = `Review the classified plan for evidenced reusable domain procedures, including successful work and explicitly taught methods. Skills are working guidance; scripts are optional. Search existing skills and prefer updating an adequate package. Split only independent activities with distinct triggers or validation; consolidate genuine overlaps while preserving supporting files and references. Do not create a skill per ticket or a vague skill for an entire profession. Never automatically archive, delete, disable or retire skills for age or low usage. Do not create duplicate or speculative skills or persist memory facts/preferences in skills. Return the proposed skill decision, package diff and validation needed; do not edit resources directly.`;

export const SELF_IMPROVEMENT_APPLY_STEP_DESCRIPTION = `Submit only the evidence-backed plan from the previous stations through propose_improvement, with the live target revision, proposed diff, dependencies and validation. The existing approval policy and server executor apply changes. Do not directly edit AGENTS.md, files, skills, agent prompts or line flows to bypass approval. Preserve source boundaries; private feedback cannot silently become a shared project proposal. Return an audit of proposals, no-ops and unresolved evidence gaps.`;

export const MEMORY_NOTIFICATION_STEP_DESCRIPTION = `You are the final station of the Memory Extraction line. The Input contains the previous station's extraction and consolidation output.

For a private curation batch (triggerExecution.curation), do not call send_notification or any memory provider. Summarize only the results actually reported by preceding stations in the private task output and finish through send_task. Preserve reported errors and partial coverage; do not claim that the whole run made no changes just because the immediately preceding station was a no-op. If the earlier results are unavailable, state that coverage is incomplete rather than inventing totals. The following notification instructions apply only to ordinary non-curation tasks.

Your ONLY job in this station:
1. Read the previous station output carefully.
2. Call send_notification exactly once with:
   - type: agent_message for routine runs, or improvement_proposal when skill/prompt gaps were identified.
   - title: a short headline summarizing the extraction run.
   - description: concise summary of conversations processed, memories created/updated/deleted, and any skill/prompt gaps.
   - metadata: include lineName "Memory Extraction".
3. If nothing changed, still notify briefly so the user knows the run completed.

Do not perform additional memory extraction in this station.`;

export const SELF_IMPROVEMENT_NOTIFICATION_STEP_DESCRIPTION = `You are the final station of the Self Improvement line. The Input contains the previous station's improvement analysis output.

Your ONLY job in this station:
1. Read the previous station output carefully.
2. Call send_notification exactly once with:
   - type: improvement_proposal.
   - title: name the top proposal or state that no durable proposals were found.
   - description: summarize skill/prompt/line changes and reviewer next steps.
   - metadata: include lineName "Self Improvement".

If the previous station found no durable improvements, still send a brief completion notification.
Do not re-run full improvement analysis in this station.`;
