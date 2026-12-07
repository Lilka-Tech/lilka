import { parseFrontmatterMarkdown, serializeFrontmatterMarkdown } from '@/server/shared/dotagents/dotagents-yaml.codec';
import { GOAL_PROGRESS_HEADING, type GoalDocument, GoalFrontmatterSchema, type GoalTurnRecord, normalizeGoalStatus } from '../types/goal.types';

const GOAL_MANAGED_KEYS = [
  'lilka-resource',
  'lilka-schema',
  'id',
  'conversationId',
  'objective',
  'status',
  'completed',
  'createdAt',
  'updatedAt',
  'completedAt',
  'turns',
  'lastRunId',
  'lastRunTrigger',
  'pauseReason',
  'lastTurn',
] as const;

function ensureProgressHeading(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return GOAL_PROGRESS_HEADING;
  return trimmed.startsWith('#') ? trimmed : `${GOAL_PROGRESS_HEADING}\n\n${trimmed}`;
}

export function parseGoalMarkdown(source: string): GoalDocument {
  const { frontmatter, body } = parseFrontmatterMarkdown(source);
  const parsed = GoalFrontmatterSchema.parse(frontmatter);
  const normalized = normalizeGoalStatus({ status: parsed.status, completed: parsed.completed });
  return {
    id: parsed.id,
    conversationId: parsed.conversationId,
    objective: parsed.objective.trim(),
    status: normalized.status,
    completed: normalized.completed,
    createdAt: parsed.createdAt,
    updatedAt: parsed.updatedAt,
    completedAt: parsed.completedAt ?? null,
    turns: parsed.turns,
    lastRunId: parsed.lastRunId ?? null,
    lastRunTrigger: parsed.lastRunTrigger ?? null,
    pauseReason: parsed.pauseReason ?? null,
    lastTurn: parsed.lastTurn ?? null,
    body: ensureProgressHeading(body),
  };
}

export function serializeGoalMarkdown(document: GoalDocument, existingSource?: string | null): string {
  const normalized = normalizeGoalStatus({ status: document.status, completed: document.completed });
  const frontmatter: Record<string, unknown> = {
    'lilka-resource': 'goal',
    'lilka-schema': 1,
    id: document.id,
    conversationId: document.conversationId,
    objective: document.objective,
    status: normalized.status,
    completed: normalized.completed,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    completedAt: document.completedAt,
    turns: document.turns,
    lastRunId: document.lastRunId,
    lastRunTrigger: document.lastRunTrigger,
    pauseReason: document.pauseReason,
    lastTurn: document.lastTurn,
  };
  return serializeFrontmatterMarkdown(frontmatter, ensureProgressHeading(document.body), {
    existingSource,
    managedKeys: GOAL_MANAGED_KEYS,
  });
}

export function formatGoalTurnEntry(turn: GoalTurnRecord, turnNumber: number): string {
  return [
    `## Turn ${turnNumber} — ${turn.at}`,
    `- run: ${turn.runId}`,
    `- status: ${turn.status}`,
    `- trigger: ${turn.trigger}`,
    `- tool activity: ${turn.toolActivity ? 'yes' : 'no'}`,
    `- outcome: ${turn.outcome}`,
  ].join('\n');
}

export function appendGoalBodySection(body: string, section: string): string {
  const trimmed = body.trim();
  return trimmed ? `${trimmed}\n\n${section.trim()}` : section.trim();
}

export function appendGoalAuditEvidence(body: string, input: { at: string; status: string; evidence: string }): string {
  return appendGoalBodySection(body, [`## Audit — ${input.at}`, `- status: ${input.status}`, `- evidence: ${input.evidence.trim()}`].join('\n'));
}
