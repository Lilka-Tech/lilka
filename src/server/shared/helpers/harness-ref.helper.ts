export const HARNESS_REF_TYPES = [
  'agent',
  'agency',
  'command',
  'conversation',
  'memory',
  'message',
  'provider',
  'provider-credential',
  'model',
  'decision-model',
  'acp-provider',
  'mcp',
  'skill',
  'tool',
  'tool-pack',
  'step',
  'task',
  'task-comment',
  'trace',
  'recording',
  'trigger',
  'eval-proposal',
  'workspace-bundle',
  'workspace-lineage',
  'revision-set',
  'promotion',
] as const;

export type HarnessRefType = (typeof HARNESS_REF_TYPES)[number];

export type ParsedHarnessRef = {
  type: HarnessRefType;
  id: string;
};

export function buildHarnessRef(type: HarnessRefType, id: string): string {
  const normalizedId = id.trim();
  if (!normalizedId) {
    throw new Error(`Invalid harness ref id for type ${type}`);
  }
  return `${type}:${encodeURIComponent(normalizedId)}`;
}

export function parseHarnessRef(ref: string): ParsedHarnessRef {
  const separator = ref.indexOf(':');
  if (separator === -1) {
    throw new Error(`Invalid harness ref: ${ref}`);
  }

  const type = ref.slice(0, separator) as HarnessRefType;
  if (!HARNESS_REF_TYPES.includes(type)) {
    throw new Error(`Unsupported harness ref type: ${type}`);
  }

  const id = decodeURIComponent(ref.slice(separator + 1));
  if (!id) {
    throw new Error(`Invalid harness ref: ${ref}`);
  }

  return { type, id };
}

export function isHarnessRef(ref: string): boolean {
  try {
    parseHarnessRef(ref);
    return true;
  } catch {
    return false;
  }
}
