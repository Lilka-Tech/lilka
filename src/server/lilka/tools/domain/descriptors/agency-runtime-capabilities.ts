import { serverMessage } from '@/server/shared/i18n/server-messages';
import type { AgencyCompletionMode } from '@/server/shared/types/agency-completion-mode';
import type { ToolDefinition } from '../types/tool.types';

export type AgencyRuntimeCatalogScope = 'agency-task';

export type AgencyRuntimeCapability = ToolDefinition & {
  catalogScope: AgencyRuntimeCatalogScope;
  exposedIn: readonly AgencyCompletionMode[];
};

const ANY_AGENCY_TASK = [
  'handoff',
  'task_terminal',
  'subagency_terminal',
  'parallel_branch',
  'quality_gate',
] as const satisfies readonly AgencyCompletionMode[];
const ROUTING_MODES = ['handoff', 'task_terminal', 'subagency_terminal'] as const satisfies readonly AgencyCompletionMode[];

export const AGENCY_RUNTIME_CAPABILITY_REGISTRY: AgencyRuntimeCapability[] = [
  {
    name: 'send_task',
    description:
      'Routes work to the next line station. Accepts either a station ID or exact station name in targetStepId. On the final work station, target the Completed/Finalizado (or Failed/Falha) station with a required outcome label.',
    group: 'agency-runtime',
    catalogScope: 'agency-task',
    exposedIn: ROUTING_MODES,
    parametersSchema: {
      type: 'object',
      properties: {
        instruction: {
          type: 'string',
          description: 'What the recipient station should do next (or the final summary when routing to a terminal station).',
        },
        targetStepId: {
          type: 'string',
          description: 'Destination station ID or exact station name (nonterminal station, or Completed/Finalizado / Failed/Falha when allowed).',
        },
        observations: {
          type: 'string',
          description: 'Optional summary of what was done, key findings/decisions, and caveats or open risks for downstream stations.',
        },
        artifacts: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of created or modified outputs (file paths, URLs, document IDs, or record identifiers).',
        },
        verification: {
          type: 'string',
          description: 'Optional checks, tests, or validations already executed and their results.',
        },
        walkthrough: {
          type: 'string',
          description:
            'REQUIRED when finalizing a Line to Completed/Finalizado (with a completion label): concise executive walkthrough detailing delivered changes/artifacts (files created or modified), tests and validations executed with real outcomes, requirements and constraints verified, and any caveats.',
        },
        label: {
          type: 'string',
          enum: ['cancelado', 'concluído', 'falha', 'cancelled', 'completed', 'done', 'failed'],
          description: 'Required when targetStepId is the Completed/Finalizado or Failed/Falha terminal station.',
        },
      },
      required: ['instruction', 'targetStepId'],
    },
  },
  {
    name: 'post_task_comment',
    description: 'Appends a durable collaboration note to the current line task.',
    group: 'agency-runtime',
    catalogScope: 'agency-task',
    exposedIn: ANY_AGENCY_TASK,
    parametersSchema: {
      type: 'object',
      properties: {
        body: { type: 'string', description: 'A concise durable note, at most 8000 characters.' },
        evidence: {
          type: 'array',
          maxItems: 20,
          items: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['message', 'trace_event', 'tool_event', 'file', 'revision', 'comment'] },
              ref: { type: 'string' },
              label: { type: 'string' },
            },
            required: ['kind', 'ref'],
          },
        },
      },
      required: ['body'],
    },
  },
  {
    name: 'list_task_comments',
    description: 'Reads durable collaboration notes from the current line task.',
    group: 'agency-runtime',
    catalogScope: 'agency-task',
    exposedIn: ANY_AGENCY_TASK,
    parametersSchema: {
      type: 'object',
      properties: {
        stepId: { type: 'string' },
        attempt: { type: 'integer', minimum: 1 },
        cursor: { type: 'string', description: 'Opaque cursor returned by the previous page.' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
  },
  {
    name: 'list_past_steps',
    description: 'Lists previously completed stations from the current line task.',
    group: 'agency-runtime',
    catalogScope: 'agency-task',
    exposedIn: ANY_AGENCY_TASK,
    parametersSchema: { type: 'object', properties: {} },
  },
  {
    name: 'read_past_steps',
    description: 'Reads one previously completed station from the current line task.',
    group: 'agency-runtime',
    catalogScope: 'agency-task',
    exposedIn: ANY_AGENCY_TASK,
    parametersSchema: { type: 'object', properties: { stepId: { type: 'string' }, index: { type: 'number' } } },
  },
];

export const AGENCY_RUNTIME_CAPABILITIES = AGENCY_RUNTIME_CAPABILITY_REGISTRY;

export const AGENCY_RUNTIME_CAPABILITY_BY_NAME = new Map(AGENCY_RUNTIME_CAPABILITY_REGISTRY.map((definition) => [definition.name, definition] as const));

export function getAgencyRuntimeCapability(name: string): AgencyRuntimeCapability {
  const definition = AGENCY_RUNTIME_CAPABILITY_BY_NAME.get(name);
  if (!definition) throw new Error(`Unknown line runtime capability: ${name}`);
  return definition;
}

export function isAgencyRuntimeCapabilityExposed(name: string, completionMode: AgencyCompletionMode): boolean {
  const capability = AGENCY_RUNTIME_CAPABILITY_BY_NAME.get(name);
  return capability ? capability.exposedIn.includes(completionMode) : false;
}

export function listAgencyRuntimeCapabilities(input?: {
  catalogScope?: AgencyRuntimeCatalogScope;
  previewMode?: AgencyCompletionMode;
}): AgencyRuntimeCapability[] {
  return AGENCY_RUNTIME_CAPABILITY_REGISTRY.filter((capability) => {
    if (input?.catalogScope && capability.catalogScope !== input.catalogScope) return false;
    if (input?.previewMode && !capability.exposedIn.includes(input.previewMode)) return false;
    return true;
  });
}

export function agencyRuntimeCatalogCopy(capability: AgencyRuntimeCapability): {
  reasonCode: string;
  reason: string;
  effectiveWhen: string;
} {
  if (capability.name === 'send_task') {
    return {
      reasonCode: 'REQUIRES_AGENCY_ROUTING_STEP',
      reason: serverMessage('errors.tools.automaticallyAddedToStepsThatNeedTo'),
      effectiveWhen: 'Durante handoff, na station final de trabalho, ou ao concluir a última station de uma sub-line.',
    };
  }
  return {
    reasonCode: 'REQUIRES_AGENCY_TASK_CONTEXT',
    reason: serverMessage('errors.tools.automaticallyAddedWhileRunningACompatibleAgency'),
    effectiveWhen: 'Durante qualquer execução de task de line.',
  };
}
