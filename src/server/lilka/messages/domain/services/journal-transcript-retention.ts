import { StreamCapacityError, StreamRunRetention } from '@/server/shared/helpers/http/stream-resource-budget';
import { jsonEncodingAllowance, TransportCapacityError } from '@/server/shared/helpers/http/transport-owner';
import { toolExecutionFailureCode } from '@/server/shared/helpers/tool-execution-outcome';
import type { StoredStreamPart } from '@/server/shared/types/message-generation.type';
export function transcriptRetainedBytes(value: unknown): number {
  return Math.max(256, jsonEncodingAllowance(value, 8 * 1024 * 1024, 4) - 768);
}
export function retainTranscriptValue(owner: StreamRunRetention, value: unknown): void {
  owner.retainBytes(transcriptRetainedBytes(value));
}
const CONTROL_TOOLS = new Set([
  'send_task',
  'submit_result',
  'spawn_subagent',
  'spawn_subagent_team',
  'ask_parent',
  'delegate_task',
  'spawn_team',
  'workflow_transition',
]);
const CODE_MODE_PART_TYPES = new Set(['code-mode-tool-call', 'code-mode-tool-result', 'code-mode-log']);
const SEMANTIC_PART_TYPES = new Set([
  'text-delta',
  'text',
  'reasoning',
  'reasoning-delta',
  'tool-call',
  'tool-result',
  'tool-error',
  'a2ui-message',
  ...CODE_MODE_PART_TYPES,
]);
const RETAINED_TEXT_PART_TYPES = new Set(['text-delta', 'text']);
const MAX_WORKING_SET_BYTES = 8 * 1024 * 1024;
const isFailedToolResultOutput = (output: unknown): boolean =>
  toolExecutionFailureCode(output) !== null || Boolean(output && typeof output === 'object' && (output as { success?: unknown }).success === false);
const control = (part: StoredStreamPart) =>
  part.type === 'error' ||
  part.type === 'tool-error' ||
  (['tool-call', 'tool-result', 'tool-error'].includes(part.type) && CONTROL_TOOLS.has(String(part.toolName)));
/** A bounded working set, never the canonical transcript. All emitted parts are
 * journaled by the caller; once externalized only protocol controls remain here. */
export class JournalTranscriptRetention {
  private payload = new StreamRunRetention();
  private readonly metadata = new StreamRunRetention();
  private readonly text = new StreamRunRetention();
  private identities = new WeakSet<object>();
  private readonly narratives = new WeakSet<object>();
  private readonly arrays = new Set<StoredStreamPart[]>();
  private semantic = false;
  private successfulToolResult = false;
  externalized = false;
  constructor(private readonly threshold = 512 * 1024) {}
  get hasSemanticOutput() {
    return this.semantic;
  }
  get hasSuccessfulToolResult() {
    return this.successfulToolResult;
  }
  private check(bytes: number) {
    if (this.payload.snapshot().retainedBytes + this.text.snapshot().retainedBytes + this.metadata.snapshot().retainedBytes + bytes > MAX_WORKING_SET_BYTES)
      throw new StreamCapacityError('JOURNAL_TRANSCRIPT_WORKING_SET_CAPACITY');
  }
  retainNarrative(text: string): void {
    // Charge true incremental UTF-16/UTF-8 string memory instead of per-chunk JSON object framing,
    // so thousands of small streaming text/reasoning deltas never blow the working-set ceiling.
    const cost = Math.max(1, Buffer.byteLength(text, 'utf8') * 2);
    this.check(cost);
    this.text.retainBytes(cost);
  }
  append(parts: StoredStreamPart[], part: StoredStreamPart): void {
    this.trackArray(parts);
    this.trackPartActivity(part);
    const isControl = control(part);
    if (this.externalized && !isControl) return;
    const cost = this.measurePartBytes(part, isControl);
    if (cost === null || (!this.externalized && this.payload.snapshot().retainedBytes + cost > this.threshold)) {
      this.externalize();
      if (!isControl) return;
    }
    this.retainPartReference(parts, part, cost as number);
  }
  private trackArray(parts: StoredStreamPart[]): void {
    if (this.arrays.has(parts)) return;
    if (this.arrays.size >= 64) throw new StreamCapacityError('JOURNAL_TRANSCRIPT_ARRAY_CAPACITY');
    this.check(256);
    this.metadata.retainBytes(256);
    this.arrays.add(parts);
  }
  private trackPartActivity(part: StoredStreamPart): void {
    if (SEMANTIC_PART_TYPES.has(part.type)) this.semantic = true;
    if (part.type === 'tool-result' && !isFailedToolResultOutput(part.output)) this.successfulToolResult = true;
    const narrative = part.text ?? part.textDelta;
    // Only visible text deltas accumulate in generation.text; reasoning deltas are journaled to disk
    // and dropped from the working set once externalized, so never bill reasoning deltas against text RAM.
    if (RETAINED_TEXT_PART_TYPES.has(part.type) && typeof narrative === 'string' && !this.narratives.has(part)) {
      this.retainNarrative(narrative);
      this.narratives.add(part);
    }
  }
  private retainPartReference(parts: StoredStreamPart[], part: StoredStreamPart, cost: number): void {
    if (!this.identities.has(part)) {
      this.check(cost);
      this.payload.retainBytes(cost);
      this.identities.add(part);
    }
    // Arrays contain additional references, not additional serialized payloads.
    this.check(328);
    this.payload.retainBytes(328);
    Array.prototype.push.call(parts, part);
  }
  private measurePartBytes(part: StoredStreamPart, isControl: boolean): number | null {
    if (isControl) return transcriptRetainedBytes(part);
    const remaining = Math.max(0, this.threshold - this.payload.snapshot().retainedBytes);
    try {
      return Math.max(256, jsonEncodingAllowance(part, Math.max(1024, remaining + 768), 4) - 768);
    } catch (error) {
      if (error instanceof TransportCapacityError && error.message === 'Transport encoding capacity exceeded') return null;
      throw error;
    }
  }
  private externalize(): void {
    const next = new StreamRunRetention();
    const identities = new WeakSet<object>();
    try {
      for (const array of this.arrays)
        for (const part of array)
          if (control(part)) {
            if (!identities.has(part)) {
              retainTranscriptValue(next, part);
              identities.add(part);
            }
            next.retainBytes(328);
          }
    } catch (error) {
      next.clear();
      throw error;
    }
    // Transfer credit before releasing any still-retained control references.
    for (const array of this.arrays) {
      let at = 0;
      for (const part of array) if (control(part)) array[at++] = part;
      array.length = at;
    }
    this.payload.clear();
    this.payload = next;
    this.identities = identities;
    this.externalized = true;
  }
  snapshot() {
    return {
      externalized: this.externalized,
      retainedBytes: this.payload.snapshot().retainedBytes + this.text.snapshot().retainedBytes + this.metadata.snapshot().retainedBytes,
      arrays: this.arrays.size,
    };
  }
  clear() {
    for (const array of this.arrays) array.length = 0;
    this.arrays.clear();
    this.payload.clear();
    this.text.clear();
    this.metadata.clear();
    this.identities = new WeakSet();
  }
}
/** Lets existing model-runtime push sites use the same bounded working set. */
export class JournalRetainedParts extends Array<StoredStreamPart> {
  static get [Symbol.species]() {
    return Array;
  }
  constructor(private readonly owner: JournalTranscriptRetention) {
    super();
  }
  override push(...parts: StoredStreamPart[]): number {
    for (const part of parts) this.owner.append(this, part);
    return this.length;
  }
  get hasSemanticOutput() {
    return this.owner.hasSemanticOutput;
  }
  get hasSuccessfulToolResult() {
    return this.owner.hasSuccessfulToolResult;
  }
}
