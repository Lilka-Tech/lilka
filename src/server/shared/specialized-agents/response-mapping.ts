import { AgentIoProfileSchema } from './agent-io-profile.schema';
import { stableDigest } from './stable-digest';

type MappingContext = { assistantText: string; parsedJson?: unknown };

type MappingOp = { op: string; path?: string; value?: unknown; fields?: Record<string, MappingOp>; inner?: MappingOp };

function readPath(root: unknown, pointer: string): unknown {
  if (!pointer || pointer === '/') return root;
  const segments = pointer.startsWith('/') ? pointer.slice(1).split('/') : pointer.split('/');
  let current: unknown = root;
  for (const segment of segments) {
    if (current === null || current === undefined || typeof current !== 'object') return undefined;
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined;
      current = current[index];
      continue;
    }
    if (!Object.hasOwn(current, segment)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function applyMappingOp(op: MappingOp, context: MappingContext): unknown {
  switch (op.op) {
    case 'path':
      return readPath(context.parsedJson ?? tryParseJson(context.assistantText), op.path ?? '');
    case 'literal':
      return op.value;
    case 'parseJson': {
      const parsed = tryParseJson(context.assistantText);
      return op.inner ? applyMappingOp(op.inner, { ...context, parsedJson: parsed }) : parsed;
    }
    case 'object': {
      const fields = op.fields ?? {};
      const out: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(fields)) out[key] = applyMappingOp(child, context);
      return out;
    }
    default:
      throw new Error('RESPONSE_MAPPING_UNSUPPORTED_OP');
  }
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function mapAssistantResponse(profile: unknown, assistantText: string): Record<string, unknown> {
  const parsedProfile = AgentIoProfileSchema.safeParse(profile);
  if (!parsedProfile.success || !parsedProfile.data.response) throw new Error('RESPONSE_MAPPING_PROFILE_INVALID');
  if (parsedProfile.data.response.source.kind !== 'assistant.content') throw new Error('RESPONSE_MAPPING_SOURCE_UNSUPPORTED');
  const decode = parsedProfile.data.response.decode ?? 'text';
  const context: MappingContext = {
    assistantText,
    ...(decode === 'json' ? { parsedJson: tryParseJson(assistantText) } : {}),
  };
  const mapped = applyMappingOp(parsedProfile.data.response.data as MappingOp, context);
  if (!mapped || typeof mapped !== 'object' || Array.isArray(mapped)) throw new Error('RESPONSE_MAPPING_RESULT_INVALID');
  return mapped as Record<string, unknown>;
}

export type ToolResultCandidate = {
  /** Logical tool reference (ref/runtimeName/name) of the executed tool. */
  toolRef: string;
  callId: string;
  runId: string;
  /** Digest of the arguments the tool was called with. */
  inputDigest?: string;
  status: 'success' | 'error';
  output: unknown;
};

export type ToolResultMappingContext = {
  runId: string;
  /** Digest of the execution input; required when the profile asks for `same-run-and-input-digest`. */
  inputDigest?: string;
};

export type ToolResultMappingOutput = {
  data: Record<string, unknown>;
  provenance: { source: 'tool.result'; toolRef: string; callId: string; runId: string; inputDigest?: string; outputDigest: string };
};

export function digestToolInput(input: unknown): string {
  return stableDigest(input);
}

/**
 * Maps a tool result (instead of the assistant text) into the declared envelope data. Only a successful
 * result of the declared tool within the same run (and, when requested, the same input digest) is
 * eligible. Zero matches or several matches are errors; "the last result" is never picked implicitly.
 */
export function mapToolResultResponse(profile: unknown, results: readonly ToolResultCandidate[], context: ToolResultMappingContext): ToolResultMappingOutput {
  const parsedProfile = AgentIoProfileSchema.safeParse(profile);
  if (!parsedProfile.success || !parsedProfile.data.response) throw new Error('RESPONSE_MAPPING_PROFILE_INVALID');
  const { source, data } = parsedProfile.data.response;
  if (source.kind !== 'tool.result' || !source.toolRef) throw new Error('RESPONSE_MAPPING_SOURCE_UNSUPPORTED');
  const matchesInput = (source.match ?? 'same-run-and-input-digest') === 'same-run-and-input-digest';
  if (matchesInput && !context.inputDigest) throw new Error('RESPONSE_MAPPING_INPUT_DIGEST_REQUIRED');

  const eligible = results.filter(
    (result) =>
      result.runId === context.runId &&
      result.toolRef === source.toolRef &&
      result.status === 'success' &&
      (!matchesInput || result.inputDigest === context.inputDigest),
  );
  if (eligible.length === 0) throw new Error('RESPONSE_MAPPING_TOOL_RESULT_NOT_FOUND');
  if (eligible.length > 1) throw new Error('RESPONSE_MAPPING_TOOL_RESULT_AMBIGUOUS');
  const [selected] = eligible;

  const decode = parsedProfile.data.response.decode ?? 'json';
  const raw = typeof selected.output === 'string' ? selected.output : JSON.stringify(selected.output ?? null);
  const parsedJson = typeof selected.output === 'string' ? (decode === 'json' ? tryParseJson(selected.output) : undefined) : selected.output;
  if (decode === 'json' && parsedJson === undefined) throw new Error('RESPONSE_MAPPING_TOOL_RESULT_NOT_JSON');
  const mapped = applyMappingOp(data as MappingOp, { assistantText: raw, ...(parsedJson !== undefined ? { parsedJson } : {}) });
  if (!mapped || typeof mapped !== 'object' || Array.isArray(mapped)) throw new Error('RESPONSE_MAPPING_RESULT_INVALID');
  return {
    data: mapped as Record<string, unknown>,
    provenance: {
      source: 'tool.result',
      toolRef: selected.toolRef,
      callId: selected.callId,
      runId: selected.runId,
      ...(selected.inputDigest ? { inputDigest: selected.inputDigest } : {}),
      outputDigest: stableDigest(selected.output),
    },
  };
}
