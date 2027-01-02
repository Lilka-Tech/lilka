import type { AgencyCompletionMode, LineTopologyStepSummary } from '@/server/lilka/tasks/domain/types/task.types';
import { AGENCY_FAIL_STEP_NAME, AGENCY_FINAL_STEP_NAME, AGENCY_OUTCOME_LABELS } from '@/server/shared/constants/agency-final-step.constants';
import {
  isFailStepKind,
  isFinalStepKind,
  isHumanGateStepKind,
  isQualityGateStepKind,
  isTerminalStepKind,
  type StepKind,
} from '@/server/shared/constants/step-kind.constants';

export type AgencyOrchestrationOperationalInput = {
  completionMode: AgencyCompletionMode;
  finalStepId?: string | null;
  failStepId?: string | null;
  allowedNextStepIds?: string[];
  nextStepLabels?: string[];
  protocolNudge?: boolean;
};

export type UpstreamTrailRecord = {
  stepId: string;
  stepName: string;
  status: string;
  attempt?: number;
  output?: string | null;
  observations?: string | null;
  artifacts?: string[] | null;
  verification?: string | null;
};

export type LineContextBlockInput = {
  lineName: string;
  lineGoal: string;
  taskTitle?: string | null;
  currentStepId?: string | null;
  currentStepName: string;
  currentStepDescription?: string | null;
  stepKind?: StepKind;
  completionMode: AgencyCompletionMode;
  continuousLoop?: boolean;
  parallelBranch?: boolean;
  attempt?: number;
  maxAttempts?: number;
  entryStepId?: string | null;
  finalStepId?: string | null;
  failStepId?: string | null;
  allowedNextStepIds?: string[];
  topologySteps: LineTopologyStepSummary[];
  upstreamRecords?: UpstreamTrailRecord[];
};

const CORE_PROTOCOL = [
  '## Lilka line orchestration',
  'Own only this station within the Line. Do not repeat completed upstream work, and finish by calling `send_task` (prose alone does not advance the Line).',
  '`send_task` fields: `instruction` (next action or final summary), `targetStepId` (allowed station ID or station name), optional `observations` (what was done, decisions, caveats), `artifacts` (files/URLs/IDs and known versions), `verification` (checks run and outcomes), `walkthrough` (REQUIRED when completing the root Line to Completed/Finalizado: delivered changes/artifacts, tests/validations run with real outcomes, requirements verified, and caveats), and `label` for terminal stations.',
  'Check `list_task_comments` for notes left by other stations; use `post_task_comment` only when the note is relevant to another Line agent or the user (durable decisions, verified findings, ruled-out approaches, or blockers); never duplicate routine progress or the handoff.',
].join('\n');

const PARALLEL_BRANCH_PROTOCOL = [
  '## Lilka line orchestration',
  'The Line shares responsibility for the overall task outcome. Own only your assigned branch, avoid repeating completed work, and return evidence the parallel parent can merge; do not call `send_task`.',
  'Check `list_task_comments` for notes from other stations; use `post_task_comment` only when the note is relevant to another Line agent or the user; do not duplicate your branch output.',
].join('\n');

const QUALITY_GATE_PROTOCOL = [
  '## Lilka line orchestration',
  'You own an automated quality gate station. Do not call `send_task` — Lilka routes forward or back automatically from your JSON verdict and retry budget.',
  'Inspect strictly within your station scope, then end with a strict JSON object. When `"status"` is `"approved"`, `"walkthrough"` is REQUIRED and must cover delivered changes/artifacts, tests/validations run with real outcomes, requirements & constraints verified, and any caveats:',
  '```json',
  '{ "status": "approved" | "changes_required", "feedback": "<concise evidence, findings, and exact items to address when changes_required>", "walkthrough": "<REQUIRED when approved: delivered changes/artifacts, tests/validations run with real outcomes, requirements & constraints verified, and caveats>" }',
  '```',
  'Use `post_task_comment` only when a durable note is relevant to another Line agent or the user; do not duplicate your verdict.',
].join('\n');

const MAX_GOAL_CHARS = 320;
const MAX_TASK_TITLE_CHARS = 200;
const MAX_DESCRIPTION_CHARS = 500;
const MAX_TRAIL_ITEMS = 8;
const MAX_TRAIL_TEXT_CHARS = 500;
const MAX_TRAIL_VERIFICATION_CHARS = 300;
const MAX_DEST_DESC_CHARS = 160;
const MAX_PARTICIPANT_DESC_CHARS = 160;

const LINE_EXPLANATION = 'A Line is a collaborative multi-station workflow. The map shows how work flows, not permission to act for another station.';
const TASK_COMMENTS_GUIDANCE =
  'Collaboration: Check list_task_comments to read notes left by other stations; use post_task_comment to record durable decisions, verified findings, ruled-out approaches, or blockers.';

function compactSingleLine(value: string | null | undefined, maxChars: number): string {
  if (!value) return '';
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(0, maxChars - 3)).trimEnd()}...`;
}

function resolveCurrentStation(
  input: LineContextBlockInput,
  byId: ReadonlyMap<string, LineTopologyStepSummary>,
  participants: LineTopologyStepSummary[],
): LineTopologyStepSummary | undefined {
  if (input.currentStepId) return byId.get(input.currentStepId);
  const name = input.currentStepName.trim().toLowerCase();
  const matches = participants.filter((step) => step.name.trim().toLowerCase() === name);
  return matches.length === 1 ? matches[0] : undefined;
}

function resolveStationKind(input: LineContextBlockInput, current?: LineTopologyStepSummary): StepKind | 'parallel_branch' {
  if (input.parallelBranch || input.completionMode === 'parallel_branch' || current?.parentId) return 'parallel_branch';
  if (input.completionMode === 'quality_gate') return 'quality_gate';
  return input.stepKind ?? current?.stepKind ?? 'normal';
}

function indexLine(input: LineContextBlockInput) {
  const byId = new Map(input.topologySteps.map((step) => [step.id, step]));
  const finalId = input.finalStepId ?? input.topologySteps.find((step) => isFinalStepKind(step.stepKind))?.id;
  const failId = input.failStepId ?? input.topologySteps.find((step) => isFailStepKind(step.stepKind))?.id;
  const terminalIds = new Set([finalId, failId].filter((id): id is string => Boolean(id)));
  const participants = [...byId.values()].filter((step) => !terminalIds.has(step.id) && !isTerminalStepKind(step.stepKind));
  const current = resolveCurrentStation(input, byId, participants);
  const kind = resolveStationKind(input, current);
  const branches = new Map<string, LineTopologyStepSummary[]>();
  for (const step of participants) {
    if (!step.parentId) continue;
    const siblings = branches.get(step.parentId) ?? [];
    siblings.push(step);
    branches.set(step.parentId, siblings);
  }
  const visible = (id: string) => !byId.get(id)?.parentId && !(input.continuousLoop && id === finalId);
  const name = (id: string) => (id === finalId ? 'Completed' : id === failId ? 'Failed' : (byId.get(id)?.name ?? id));
  return { byId, finalId, failId, terminalIds, participants, current, branches, kind, visible, name };
}

type LineMap = ReturnType<typeof indexLine>;

function markedName(step: LineTopologyStepSummary, map: LineMap): string {
  return `${step.name}${step === map.current ? ' [YOU ARE HERE]' : ''}`;
}

function formatGateForwardRoute(step: LineTopologyStepSummary, map: LineMap, destinations: string[]): string {
  const forward = step.qualityGate ? [step.qualityGate.approvedStepId] : destinations.filter((id) => id !== step.returnStepId);
  if (forward.length > 1) return `configured: ${forward.map(map.name).join(' | ')}`;
  if (forward.length === 1 && map.visible(forward[0])) return `approved -> ${map.name(forward[0])}`;
  return '';
}

function formatGateRoutes(step: LineTopologyStepSummary, map: LineMap, destinations: string[]): string {
  const gate = step.qualityGate;
  const retryId = gate ? gate.retryStepId : step.returnStepId;
  const forward = formatGateForwardRoute(step, map, destinations);
  const routes: string[] = [];
  if (forward) routes.push(forward);
  if (retryId && map.visible(retryId)) routes.push(`changes_required (retry) -> ${map.name(retryId)}`);
  if (gate) {
    const exhausted = gate.onMaxRetriesExceeded === 'bypass' ? 'bypass to approved route' : map.failId ? map.name(map.failId) : 'fail';
    routes.push(`retry limit: ${gate.maxRetries}; exhausted -> ${exhausted}`);
  }
  return ` (quality gate)${routes.length ? ` — ${routes.join('; ')}` : ''}`;
}

function formatTopologyRoute(step: LineTopologyStepSummary, map: LineMap, path: ReadonlySet<string>, destinations: string[]): string {
  if (!destinations.length) return '';
  const targets = destinations.map((id) => (id === step.returnStepId || path.has(id) ? `return to ${map.name(id)}` : map.name(id)));
  return ` -> ${targets.length > 1 ? 'alternatives: ' : ''}${targets.join(' | ')}`;
}

function formatTopologyRow(step: LineTopologyStepSummary, map: LineMap, path: ReadonlySet<string>, destinations: string[]): string {
  const branches = map.branches.get(step.id);
  const source = markedName(step, map);
  const kind = step === map.current ? map.kind : step.stepKind;
  if (kind === 'parallel_branch' || step.parentId) return `${source} (parallel branch)`;
  if (!branches && isQualityGateStepKind(kind)) return source + formatGateRoutes(step, map, destinations);
  const role = branches
    ? ` (parallel parent) — branches: ${branches.map((child) => markedName(child, map)).join(' + ')}; join at ${step.name}`
    : isHumanGateStepKind(kind)
      ? ' (human gate)'
      : '';
  return `${source}${role}${formatTopologyRoute(step, map, path, destinations)}`;
}

function buildTopologySection(map: LineMap, entryStepId?: string | null): string | null {
  const rows: string[] = [];
  const visited = new Set<string>();
  const path = new Set<string>();
  // Only an edge back into the active path is a return. Two paths reaching the same station are a join.
  const visit = (step?: LineTopologyStepSummary) => {
    if (!step || visited.has(step.id) || map.terminalIds.has(step.id) || isTerminalStepKind(step.stepKind)) return;
    visited.add(step.id);
    path.add(step.id);
    const destinations = [...new Set(step.allowedNextStepIds ?? [])].filter(map.visible);
    rows.push(`- ${rows.length + 1}. ${formatTopologyRow(step, map, path, destinations)}`);
    for (const id of destinations) visit(map.byId.get(id));
    path.delete(step.id);
  };
  if (entryStepId) visit(map.byId.get(entryStepId));
  for (const step of map.participants) {
    if (!step.parentId || !map.byId.has(step.parentId)) visit(step);
  }
  const entry = entryStepId ? map.byId.get(entryStepId) : undefined;
  return rows.length ? [`Topology: configured routes${entry ? ` (entry: ${entry.name})` : ''}`, ...rows].join('\n') : null;
}

function formatParticipantRow(step: LineTopologyStepSummary, map: LineMap): string {
  const agentPart = isHumanGateStepKind(step.stepKind)
    ? ' (human reviewer)'
    : step.subAgencyName
      ? ` (sub-Line: ${step.subAgencyName})`
      : step.agentName
        ? ` (agent: ${step.agentName})`
        : '';
  const marker = step === map.current ? ' [YOU ARE HERE]' : '';
  const desc = compactSingleLine(step.description, MAX_PARTICIPANT_DESC_CHARS);
  const descPart = desc ? ` — ${desc}` : '';
  return `- ${step.name}${agentPart}${marker}${descPart}`;
}

function formatAttemptLabel(attempt?: number, maxAttempts?: number): string {
  if (!attempt || attempt < 1) return '';
  return `, attempt: ${attempt}${maxAttempts && maxAttempts > 0 ? `/${maxAttempts}` : ''}`;
}

function formatUpstreamTrailEntry(record: UpstreamTrailRecord): string {
  const attemptTag = record.attempt && record.attempt > 1 ? ` (attempt ${record.attempt})` : '';
  const summarySource = record.observations?.trim() || record.output?.trim() || '';
  const summary = compactSingleLine(summarySource, MAX_TRAIL_TEXT_CHARS) || 'completed';
  const artifacts = (record.artifacts ?? []).map((item) => item.trim()).filter(Boolean);
  const artifactPart = artifacts.length > 0 ? ` | artifacts: ${artifacts.slice(0, 6).join(', ')}` : '';
  const verificationPart = record.verification?.trim() ? ` | verification: ${compactSingleLine(record.verification, MAX_TRAIL_VERIFICATION_CHARS)}` : '';
  return `- ${record.stepName}${attemptTag}: ${summary}${artifactPart}${verificationPart}`;
}

function buildUpstreamTrailSection(records: readonly UpstreamTrailRecord[] | undefined, terminalIds: ReadonlySet<string>): string | null {
  if (!records?.length) return null;
  const completed = records.filter((record) => record.status === 'completed' && !terminalIds.has(record.stepId));
  if (completed.length === 0) return null;
  const recent = completed.slice(-MAX_TRAIL_ITEMS);
  return ['Upstream trail:', ...recent.map(formatUpstreamTrailEntry)].join('\n');
}

function resolveDestinationName(member: LineTopologyStepSummary | undefined, isFinal: boolean, isFail: boolean): string {
  if (member?.name) return member.name;
  if (isFinal) return AGENCY_FINAL_STEP_NAME;
  return isFail ? AGENCY_FAIL_STEP_NAME : 'Unknown station';
}

function formatTerminalDestinationNote(isFinal: boolean, isFail: boolean, subLine: boolean): string {
  if (isFinal) return ` (terminal — requires label: ${AGENCY_OUTCOME_LABELS.join('/')}${subLine ? '' : '; walkthrough REQUIRED for concluído'})`;
  if (isFail) return ' (terminal — requires label: falha)';
  return '';
}

function formatDestinationSuffix(member: LineTopologyStepSummary | undefined, isFinal: boolean, isFail: boolean, subLine: boolean): string {
  const desc = compactSingleLine(member?.description, MAX_DEST_DESC_CHARS);
  const owner = isHumanGateStepKind(member?.stepKind)
    ? ' [owner: Human Reviewer — pauses Line for human review]'
    : member?.subAgencyName
      ? ` [sub-Line: ${member.subAgencyName}]`
      : member?.agentName
        ? ` [owner: ${member.agentName}]`
        : '';
  const descPart = desc ? ` — ${desc}` : '';
  const terminalNote = formatTerminalDestinationNote(isFinal, isFail, subLine);
  return `${owner}${descPart}${terminalNote}`;
}

function resolveDestinationLabel(id: string, map: LineMap, subLine: boolean): string {
  const member = map.byId.get(id);
  const isFinal = id === map.finalId || isFinalStepKind(member?.stepKind);
  const isFail = id === map.failId || isFailStepKind(member?.stepKind);
  const name = resolveDestinationName(member, isFinal, isFail);
  return `- ${name} (${id})${formatDestinationSuffix(member, isFinal, isFail, subLine)}`;
}

function canChooseDestination(kind: LineMap['kind']): boolean {
  return kind !== 'parallel_branch' && !isQualityGateStepKind(kind) && !isHumanGateStepKind(kind);
}

function resolveConfiguredDestinations(input: LineContextBlockInput, map: LineMap): string[] {
  if (!canChooseDestination(map.kind)) return [];
  if (input.allowedNextStepIds?.length) return input.allowedNextStepIds.filter(map.visible);
  if (map.current?.allowedNextStepIds?.length) return map.current.allowedNextStepIds.filter(map.visible);
  if (input.completionMode === 'task_terminal' || input.completionMode === 'subagency_terminal') {
    return [...map.terminalIds].filter(map.visible);
  }
  return map.participants.filter((step) => !step.parentId).map((step) => step.id);
}

function buildDestinationsSection(input: LineContextBlockInput, map: LineMap): string | null {
  const destinationIds = resolveConfiguredDestinations(input, map);
  if (destinationIds.length === 0) return null;
  const lines = destinationIds.map((id) => resolveDestinationLabel(id, map, input.completionMode === 'subagency_terminal'));
  return ['Allowed next stations:', ...lines].join('\n');
}

function formatParallelBranchOutput(map: LineMap): string {
  const parentId = map.current?.parentId;
  const parent = parentId ? map.byId.get(parentId) : undefined;
  const siblings = parentId ? map.branches.get(parentId)?.filter((step) => step !== map.current) : [];
  const peers = siblings?.length ? ` Parallel siblings: ${siblings.map((step) => step.name).join(', ')}.` : '';
  return `Output: Return only your branch result and evidence to the parallel parent${parent ? ` ${parent.name}` : ''} for merging. Do not route.${peers}`;
}

function formatStationOutput(input: LineContextBlockInput, map: LineMap): string {
  if (map.kind === 'parallel_branch') return formatParallelBranchOutput(map);
  if (isQualityGateStepKind(map.kind))
    return 'Output: Return only a JSON verdict with evidence in feedback and a walkthrough on approval. Lilka handles routing and retries.';
  if (isHumanGateStepKind(map.kind)) return 'Output: The human reviewer decides the next station.';
  if (input.completionMode === 'subagency_terminal') return 'Output: Close this sub-Line with a labeled terminal handoff. The parent Line owns continuation.';
  if (input.completionMode === 'task_terminal') return 'Output: Send a labeled terminal summary with evidence and a walkthrough on completion.';
  return 'Output: Hand off the next action, artifact references, verification and remaining risks only to an allowed next station.';
}

export function buildLineContextBlock(input: LineContextBlockInput): string {
  const lines: string[] = ['<line_context>'];
  const lineName = input.lineName.trim() || 'Line';
  const taskTitle = compactSingleLine(input.taskTitle, MAX_TASK_TITLE_CHARS);
  const lineGoal = compactSingleLine(input.lineGoal, MAX_GOAL_CHARS);
  lines.push(`Line: ${lineName}`);
  lines.push(LINE_EXPLANATION);
  if (taskTitle) lines.push(`Task: ${taskTitle}`);
  if (lineGoal) lines.push(`Goal: ${lineGoal}`);
  if (input.continuousLoop) lines.push('Mode: continuous loop — routing to Completed is disabled. The Line continues until cancelled or Failed.');
  const map = indexLine(input);
  const topology = buildTopologySection(map, input.entryStepId);
  if (topology) lines.push(topology);
  if (map.participants.length) lines.push('Participants & responsibilities:', ...map.participants.map((step) => formatParticipantRow(step, map)));
  const marker = map.current ? '' : ' [YOU ARE HERE]';
  lines.push(`Current station: ${input.currentStepName} (kind: ${map.kind}${formatAttemptLabel(input.attempt, input.maxAttempts)})${marker}`);
  // Explicit null means the station instructions are already present in the agent prompt.
  const description = input.currentStepDescription === undefined ? map.current?.description : input.currentStepDescription;
  const responsibility = compactSingleLine(description, MAX_DESCRIPTION_CHARS);
  if (responsibility) lines.push(`Responsibility: ${responsibility}`);
  lines.push("Scope: Complete ONLY this station's responsibility; do not repeat completed upstream work.");
  lines.push('Leave other stations’ work and decisions to their owners. If an essential input or criterion is missing, ask its owner or report the blocker.');
  lines.push('Handoff: Identify the received artifact and version from the current input or incoming handoff when available. Never guess a version.');
  lines.push(
    'Evidence: For each assigned criterion, report what you checked, the observed result and what remains unverified. Cite the exact output version when known.',
  );
  lines.push(TASK_COMMENTS_GUIDANCE);

  const trail = buildUpstreamTrailSection(input.upstreamRecords, map.terminalIds);
  if (trail) lines.push(trail);
  lines.push(formatStationOutput(input, map));
  const destinations = buildDestinationsSection(input, map);
  if (destinations) lines.push(destinations);
  lines.push('</line_context>');
  return lines.join('\n');
}

function buildTerminalRoleSection(input: AgencyOrchestrationOperationalInput, requireWalkthrough: boolean): string {
  const lines = [
    '### Final work station',
    `Finish this station, then call \`send_task\` targeting \`${AGENCY_FINAL_STEP_NAME}\` (or \`${AGENCY_FAIL_STEP_NAME}\` on failure) with a required \`label\`: ${AGENCY_OUTCOME_LABELS.join(', ')}.`,
  ];
  if (requireWalkthrough) {
    lines.push(
      'When completing the Line (`concluído` / `completed`), `walkthrough` is REQUIRED in `send_task` and must cover delivered changes/artifacts, tests/validations run with real outcomes, requirements verified, and any caveats.',
    );
  }
  if (input.finalStepId) lines.push(`Final station id: ${input.finalStepId}`);
  if (input.failStepId) lines.push(`Failure station id (only if outcome is falha): ${input.failStepId}`);
  return lines.join('\n');
}

function buildHandoffRoleSections(nextStepLabels: readonly string[] | undefined): string[] {
  const sections = ['### Handoff\nAfter completing this station, call `send_task` targeting an allowed next station (by ID or name).'];
  if (nextStepLabels?.length) sections.push(`Allowed next stations:\n${nextStepLabels.join('\n')}`);
  return sections;
}

function buildRoleSection(input: AgencyOrchestrationOperationalInput): string[] {
  if (input.completionMode === 'quality_gate') return [];
  if (input.completionMode === 'parallel_branch') {
    return ['### Parallel role\nComplete only this branch. The parallel parent merges outputs; do not call `send_task`.'];
  }
  if (input.completionMode === 'task_terminal') return [buildTerminalRoleSection(input, true)];
  if (input.completionMode === 'subagency_terminal') return [buildTerminalRoleSection(input, false)];
  return buildHandoffRoleSections(input.nextStepLabels);
}

export function buildAgencyOrchestrationOperationalBlock(input: AgencyOrchestrationOperationalInput): string {
  const header =
    input.completionMode === 'quality_gate' ? QUALITY_GATE_PROTOCOL : input.completionMode === 'parallel_branch' ? PARALLEL_BRANCH_PROTOCOL : CORE_PROTOCOL;
  const sections: string[] = [header, ...buildRoleSection(input)];

  if (input.protocolNudge && input.completionMode !== 'parallel_branch' && input.completionMode !== 'quality_gate') {
    sections.push(
      [
        '### Mandatory action now',
        'Your generation is complete. You must perform the handoff via `send_task` before ending.',
        'Do not add more prose — call the routing tool now.',
      ].join('\n'),
    );
  }

  return sections.join('\n\n');
}

export function buildProtocolNudgeUserMessage(input: {
  completionMode: AgencyCompletionMode;
  workOutput: string;
  allowedDestinations?: string[];
  destinationLabels?: Array<{ id: string; name: string }>;
  reminderAttempt?: number;
}): string {
  if (input.completionMode === 'parallel_branch') return 'Return only your branch result and evidence to the parallel parent.';
  if (input.completionMode === 'quality_gate') return 'Return only your JSON verdict with feedback and a walkthrough on approval.';
  const preview = input.workOutput.slice(0, 2000);
  const isFinalReminder = (input.reminderAttempt ?? 1) >= 2;
  const toolCallingConstraint =
    'ONLY the send_task tool is available right now. Invoke send_task via native tool-calling NOW (do NOT call execute_tools, do NOT repeat previous work, and do NOT output raw XML tags or prose).';
  if (input.completionMode === 'task_terminal') {
    return [
      isFinalReminder
        ? 'FINAL REMINDER: Invoke the send_task tool via native tool-calling NOW to finalize this task.'
        : 'Your work is complete. You must perform the handoff via send_task NOW to finalize the task.',
      toolCallingConstraint,
      '',
      `Work output to route:\n${preview}`,
      '',
      'Required send_task fields:',
      '- instruction: summary of your work output above',
      `- targetStepId: the ${AGENCY_FINAL_STEP_NAME} station id or name`,
      `- label: one of ${AGENCY_OUTCOME_LABELS.join(', ')}`,
      '- walkthrough (REQUIRED when completing the Line): executive walkthrough covering delivered changes/artifacts, tests/validations run with real outcomes, requirements verified, and any caveats',
    ].join('\n');
  }
  if (input.completionMode === 'subagency_terminal') {
    return [
      isFinalReminder
        ? 'FINAL REMINDER: Invoke the send_task tool via native tool-calling NOW to finalize this sub-line.'
        : 'Your work is complete. You must perform the handoff via send_task NOW to finalize the sub-line.',
      toolCallingConstraint,
      '',
      `Work output to route:\n${preview}`,
      '',
      'Required send_task fields:',
      '- instruction: summary of your work output above',
      `- targetStepId: the ${AGENCY_FINAL_STEP_NAME} station id or name`,
      `- label: one of ${AGENCY_OUTCOME_LABELS.join(', ')}`,
    ].join('\n');
  }
  const destinations = input.destinationLabels?.length
    ? input.destinationLabels.map((dest) => `- ${dest.name} (${dest.id})`).join('\n')
    : input.allowedDestinations?.length
      ? input.allowedDestinations.map((id) => `- ${id}`).join('\n')
      : '- one of your allowed destinations from line_context';
  return [
    isFinalReminder
      ? 'FINAL REMINDER: Invoke the send_task tool via native tool-calling NOW to route the work to the next station.'
      : 'Your work is complete. You must perform the handoff via send_task NOW.',
    toolCallingConstraint,
    '',
    `Work output to route:\n${preview}`,
    '',
    'Required send_task fields:',
    '- instruction: summary of your work output above',
    `- targetStepId (choose one exact name or UUID):\n${destinations}`,
  ].join('\n');
}
