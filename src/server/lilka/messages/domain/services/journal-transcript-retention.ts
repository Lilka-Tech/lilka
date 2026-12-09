import { StreamCapacityError, StreamRunRetention } from '@/server/shared/helpers/http/stream-resource-budget';
import { jsonEncodingAllowance } from '@/server/shared/helpers/http/transport-owner';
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
  'execute_tool',
  'workflow_transition',
]);
const CODE_MODE_PART_TYPES = new Set(['code-mode-tool-call', 'code-mode-tool-result', 'code-mode-log']);
const control = (part: StoredStreamPart) =>
  part.type === 'error' ||
  part.type === 'tool-error' ||
  CODE_MODE_PART_TYPES.has(part.type) ||
  (part.type === 'tool-result' && !!part.output && typeof part.output === 'object' && (part.output as { success?: unknown }).success === false) ||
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
  externalized = false;
  constructor(private readonly threshold = 512 * 1024) {}
  get hasSemanticOutput() {
    return this.semantic;
  }
  private check(bytes: number) {
    if (this.payload.snapshot().retainedBytes + this.text.snapshot().retainedBytes + this.metadata.snapshot().retainedBytes + bytes > 8 * 1024 * 1024)
      throw new StreamCapacityError('JOURNAL_TRANSCRIPT_WORKING_SET_CAPACITY');
  }
  retainNarrative(text: string): void {
    const cost = transcriptRetainedBytes(text);
    this.check(cost);
    this.text.retainBytes(cost);
  }
  append(parts: StoredStreamPart[], part: StoredStreamPart): void {
    if (!this.arrays.has(parts)) {
      if (this.arrays.size >= 64) throw new StreamCapacityError('JOURNAL_TRANSCRIPT_ARRAY_CAPACITY');
      this.check(256);
      this.metadata.retainBytes(256);
      this.arrays.add(parts);
    }
    if (
      ['text-delta', 'text', 'reasoning', 'reasoning-delta', 'tool-call', 'tool-result', 'tool-error', 'a2ui-message'].includes(part.type) ||
      CODE_MODE_PART_TYPES.has(part.type)
    )
      this.semantic = true;
    const narrative = part.text ?? part.textDelta;
    if (['text-delta', 'text', 'reasoning', 'reasoning-delta'].includes(part.type) && typeof narrative === 'string' && !this.narratives.has(part)) {
      this.retainNarrative(narrative);
      this.narratives.add(part);
    }
    const cost = transcriptRetainedBytes(part);
    if (!this.externalized && this.payload.snapshot().retainedBytes + cost > this.threshold) this.externalize();
    if (this.externalized && !control(part)) return;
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
}
