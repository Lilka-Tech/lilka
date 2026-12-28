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
  '`send_task` fields: `instruction` (next action or final summary), `targetStepId` (allowed station ID or station name), optional `observations` (what was done, decisions, caveats), `artifacts` (files/URLs/IDs produced), `verification` (checks run and outcomes), `walkthrough` (REQUIRED when completing the Line to Completed/Finalizado: delivered changes/artifacts, tests/validations run with real outcomes, requirements verified, and caveats), and `label` for terminal stations.',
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

const LINE_EXPLANATION = 'A Line is a collaborative multi-station workflow where each participant owns one stage and routes work via send_task.';
const TASK_COMMENTS_GUIDANCE =
  'Collaboration: Check list_task_comments to read notes left by other stations; use post_task_comment to record durable decisions, verified findings, ruled-out approaches, or blockers.';

function compactSingleLine(value: string | null | undefined, maxChars: number): string {
  if (!value) return '';
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(0, maxChars - 3)).trimEnd()}...`;
}

function enqueueUnvisitedNextSteps(
  step: LineTopologyStepSummary,
  byId: ReadonlyMap<string, LineTopologyStepSummary>,
  visited: ReadonlySet<string>,
  queue: string[],
): void {
  for (const nextId of step.allowedNextStepIds ?? []) {
    if (byId.has(nextId) && !visited.has(nextId)) queue.push(nextId);
  }
}

function orderTopologySteps(steps: readonly LineTopologyStepSummary[], entryStepId?: string | null): LineTopologyStepSummary[] {
  const workSteps = steps.filter((step) => !isTerminalStepKind(step.stepKind));
  if (workSteps.length === 0) return [];
  const byId = new Map(workSteps.map((step) => [step.id, step]));
  const startId = entryStepId && byId.has(entryStepId) ? entryStepId : workSteps[0].id;
  const ordered: LineTopologyStepSummary[] = [];
  const visited = new Set<string>();
  const queue: string[] = [startId];
  while (queue.length > 0) {
    const id = queue.shift();
    const step = id && !visited.has(id) ? byId.get(id) : undefined;
    if (!step) continue;
    visited.add(step.id);
    ordered.push(step);
    enqueueUnvisitedNextSteps(step, byId, visited, queue);
  }
  return [...ordered, ...workSteps.filter((step) => !visited.has(step.id))];
}

function isCurrentStation(step: LineTopologyStepSummary, currentStepId: string | null | undefined, currentStepName: string): boolean {
  return currentStepId ? step.id === currentStepId : step.name.trim().toLowerCase() === currentStepName.trim().toLowerCase();
}

function formatTopologyNode(
  step: LineTopologyStepSummary,
  index: number,
  currentStepId: string | null | undefined,
  currentStepName: string,
  byId: ReadonlyMap<string, LineTopologyStepSummary>,
): string {
  const returnName = step.returnStepId ? byId.get(step.returnStepId)?.name : undefined;
  const gateNote = isHumanGateStepKind(step.stepKind)
    ? ' (human gate)'
    : isQualityGateStepKind(step.stepKind)
      ? returnName
        ? ` (gate, returns->${returnName})`
        : ' (gate)'
      : '';
  const marker = isCurrentStation(step, currentStepId, currentStepName) ? ' [YOU ARE HERE]' : '';
  return `${index + 1}. ${step.name}${gateNote}${marker}`;
}

function buildTopologyLine(input: LineContextBlockInput): string | null {
  const ordered = orderTopologySteps(input.topologySteps, input.entryStepId);
  if (ordered.length === 0) return null;
  const byId = new Map(ordered.map((step) => [step.id, step]));
  const nodes = ordered.map((step, index) => formatTopologyNode(step, index, input.currentStepId, input.currentStepName, byId));
  const hasTerminal = !input.continuousLoop && (Boolean(input.finalStepId) || input.topologySteps.some((step) => isFinalStepKind(step.stepKind)));
  if (hasTerminal) nodes.push('Completed');
  else if (input.continuousLoop) nodes.push('(continuous loop)');
  return `Topology: ${nodes.join(' -> ')}`;
}

function formatParticipantRow(step: LineTopologyStepSummary, currentStepId: string | null | undefined, currentStepName: string): string {
  const agentPart = isHumanGateStepKind(step.stepKind) ? ' (human reviewer)' : step.agentName ? ` (agent: ${step.agentName})` : '';
  const marker = isCurrentStation(step, currentStepId, currentStepName) ? ' [YOU ARE HERE]' : '';
  const desc = compactSingleLine(step.description, MAX_PARTICIPANT_DESC_CHARS);
  const descPart = desc ? ` — ${desc}` : '';
  return `- ${step.name}${agentPart}${marker}${descPart}`;
}

function buildParticipantsSection(input: LineContextBlockInput): string | null {
  const ordered = orderTopologySteps(input.topologySteps, input.entryStepId);
  if (ordered.length === 0) return null;
  const rows = ordered.map((step) => formatParticipantRow(step, input.currentStepId, input.currentStepName));
  return ['Participants & responsibilities:', ...rows].join('\n');
}

function resolveStationKindLabel(input: LineContextBlockInput): string {
  if (input.parallelBranch || input.completionMode === 'parallel_branch') return 'parallel_branch';
  if (input.stepKind) return input.stepKind;
  return input.completionMode === 'quality_gate' ? 'quality_gate' : 'normal';
}

function formatAttemptLabel(attempt?: number, maxAttempts?: number): string {
  const current = attempt && attempt > 0 ? attempt : 1;
  if (maxAttempts && maxAttempts > 0) return `${current}/${maxAttempts}`;
  return String(current);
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

function formatTerminalDestinationNote(isFinal: boolean, isFail: boolean): string {
  if (isFinal) return ` (terminal — requires label: ${AGENCY_OUTCOME_LABELS.join('/')}; walkthrough REQUIRED for concluído)`;
  if (isFail) return ' (terminal — requires label: falha)';
  return '';
}

function formatDestinationSuffix(member: LineTopologyStepSummary | undefined, isFinal: boolean, isFail: boolean): string {
  const desc = compactSingleLine(member?.description, MAX_DEST_DESC_CHARS);
  const owner = isHumanGateStepKind(member?.stepKind)
    ? ' [owner: Human Reviewer — pauses Line for human review]'
    : member?.agentName
      ? ` [owner: ${member.agentName}]`
      : '';
  const descPart = desc ? ` — ${desc}` : '';
  const terminalNote = formatTerminalDestinationNote(isFinal, isFail);
  return `${owner}${descPart}${terminalNote}`;
}

function resolveDestinationLabel(
  id: string,
  byId: ReadonlyMap<string, LineTopologyStepSummary>,
  finalStepId: string | null | undefined,
  failStepId: string | null | undefined,
): string {
  const member = byId.get(id);
  const isFinal = id === finalStepId || isFinalStepKind(member?.stepKind);
  const isFail = id === failStepId || isFailStepKind(member?.stepKind);
  const name = resolveDestinationName(member, isFinal, isFail);
  return `- ${name} (${id})${formatDestinationSuffix(member, isFinal, isFail)}`;
}

function resolveConfiguredDestinations(input: LineContextBlockInput): string[] {
  const expose =
    (input.completionMode === 'handoff' || input.completionMode === 'task_terminal' || input.completionMode === 'subagency_terminal') && !input.parallelBranch;
  if (!expose) return [];
  const filterContinuousLoop = (ids: string[]): string[] => {
    if (!input.continuousLoop) return ids;
    const finalIds = new Set<string>([
      ...(input.finalStepId ? [input.finalStepId] : []),
      ...input.topologySteps.filter((step) => isFinalStepKind(step.stepKind)).map((step) => step.id),
    ]);
    return ids.filter((id) => !finalIds.has(id));
  };
  if (input.allowedNextStepIds?.length) return filterContinuousLoop(input.allowedNextStepIds);
  if (input.completionMode === 'task_terminal' || input.completionMode === 'subagency_terminal') {
    return filterContinuousLoop([input.finalStepId, input.failStepId].filter((id): id is string => Boolean(id)));
  }
  return filterContinuousLoop(
    input.topologySteps
      .filter((step) => !isTerminalStepKind(step.stepKind) && step.id !== input.finalStepId && step.id !== input.failStepId)
      .map((step) => step.id),
  );
}

function buildDestinationsSection(input: LineContextBlockInput): string | null {
  const destinationIds = resolveConfiguredDestinations(input);
  if (destinationIds.length === 0) return null;
  const byId = new Map(input.topologySteps.map((step) => [step.id, step]));
  const lines = destinationIds.map((id) => resolveDestinationLabel(id, byId, input.finalStepId, input.failStepId));
  return ['Allowed next stations:', ...lines].join('\n');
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
  if (input.continuousLoop) {
    lines.push(
      'Mode: continuous loop — routing to Completed is disabled; always hand off to the next station in the loop via send_task until cancelled or Failed.',
    );
  }
  const topology = buildTopologyLine(input);
  if (topology) lines.push(topology);
  const participants = buildParticipantsSection(input);
  if (participants) lines.push(participants);
  lines.push(
    `Current station: ${input.currentStepName} (kind: ${resolveStationKindLabel(input)}, attempt: ${formatAttemptLabel(input.attempt, input.maxAttempts)})`,
  );
  const responsibility = compactSingleLine(input.currentStepDescription, MAX_DESCRIPTION_CHARS);
  if (responsibility) lines.push(`Responsibility: ${responsibility}`);
  lines.push("Scope: Complete ONLY this station's responsibility; do not repeat completed upstream work.");
  lines.push(TASK_COMMENTS_GUIDANCE);

  const terminalIds = new Set<string>([
    ...(input.finalStepId ? [input.finalStepId] : []),
    ...(input.failStepId ? [input.failStepId] : []),
    ...input.topologySteps.filter((step) => isTerminalStepKind(step.stepKind)).map((step) => step.id),
  ]);
  const trail = buildUpstreamTrailSection(input.upstreamRecords, terminalIds);
  if (trail) lines.push(trail);
  const destinations = buildDestinationsSection(input);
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
