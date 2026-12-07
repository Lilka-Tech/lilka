import { writeFile } from 'node:fs/promises';
import path from 'node:path';

const LIMITS = Object.freeze({ maxDepth: 4, maxNodes: 16, maxFieldCharacters: 1024 });
/** Does not enumerate errors or invoke getters, toString, stack, or payload. */
export function boundedErrorDiagnostic(error) {
  const seen = new WeakSet();
  let nodes = 0;
  const field = (value) => (typeof value === 'string' ? { text: value.slice(0, 1024), truncated: value.length > 1024 } : undefined);
  const own = (value, key) => {
    try {
      return Object.getOwnPropertyDescriptor(value, key)?.value;
    } catch {
      return undefined;
    }
  };
  const read = (value, depth) => {
    if (nodes >= 16) return { omitted: 'node-limit' };
    nodes++;
    if (value === null || typeof value !== 'object') return { type: typeof value, message: field(value) };
    if (seen.has(value)) return { omitted: 'cycle-or-shared-reference' };
    seen.add(value);
    const result = {
      name: field(own(value, 'name') ?? (value instanceof AggregateError ? 'AggregateError' : value instanceof Error ? 'Error' : undefined)),
      message: field(own(value, 'message')),
      code: field(own(value, 'code')),
    };
    const cause = own(value, 'cause'),
      errors = own(value, 'errors');
    if (depth >= 4) {
      if (cause !== undefined) result.cause = { omitted: 'depth-limit' };
      if (Array.isArray(errors)) result.errors = { omitted: 'depth-limit', count: own(errors, 'length') };
      return result;
    }
    if (cause !== undefined) result.cause = read(cause, depth + 1);
    if (Array.isArray(errors)) {
      const count = own(errors, 'length');
      result.errors = [];
      for (let i = 0; i < count && nodes < 16; i++) result.errors.push(read(own(errors, String(i)), depth + 1));
      result.omittedErrors = Math.max(0, count - result.errors.length);
    }
    return result;
  };
  const tree = read(error, 0);
  return { limits: LIMITS, nodes, tree };
}

/** Capture evidence without replacing or mutating the original scenario error. */
export async function captureScenarioError({ error, report, artifacts }) {
  report.failureDiagnostic = boundedErrorDiagnostic(error);
  try {
    await writeFile(
      path.join(artifacts, 'scenario-error-diagnostic.json'),
      JSON.stringify({ phase: 'scenario-before-cleanup', diagnostic: report.failureDiagnostic }, null, 2),
      { flag: 'wx' },
    );
  } catch (writeError) {
    report.diagnosticEvidenceWriteError = boundedErrorDiagnostic(writeError);
  }
}
