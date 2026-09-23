export interface ContextSnapshot {
  sections: string[];
  tokens: number;
  metadata?: Readonly<Record<string, unknown>>;
}
export interface ContextActionSpec {
  id: string;
  kind: 'retrieve' | 'filter' | 'compress' | 'inject';
  whenTokensAtLeast?: number;
}
export type ContextPatch = { op: 'append'; value: string } | { op: 'replace'; sections: string[] } | { op: 'filter'; indexes: number[] };
export interface ContextActionPort {
  run(input: Readonly<ContextSnapshot>, signal?: AbortSignal): Promise<ContextPatch | null>;
}

export class ContextHookComposer {
  constructor(
    private readonly actions: Readonly<Record<string, ContextActionPort>>,
    private readonly fallback?: ContextActionPort,
  ) {}

  async compose(initial: ContextSnapshot, plan: readonly ContextActionSpec[], signal?: AbortSignal) {
    let working: ContextSnapshot = { ...initial, sections: [...initial.sections], metadata: Object.freeze({ ...(initial.metadata ?? {}) }) };
    const trace: Array<{ id: string; status: 'applied' | 'skipped' | 'fallback' }> = [];
    for (const spec of plan) {
      if (signal?.aborted) throw new Error('HOOK_CONTEXT_CANCELLED');
      if (spec.whenTokensAtLeast !== undefined && working.tokens < spec.whenTokensAtLeast) {
        trace.push({ id: spec.id, status: 'skipped' });
        continue;
      }
      const action = this.actions[spec.id];
      const executor = action ?? this.fallback;
      if (!executor) throw new Error('HOOK_CONTEXT_ACTION_UNAVAILABLE');
      const patch = await executor.run(Object.freeze({ ...working, sections: Object.freeze([...working.sections]) as unknown as string[] }), signal);
      if (signal?.aborted) throw new Error('HOOK_CONTEXT_CANCELLED');
      working = this.apply(working, patch);
      trace.push({ id: spec.id, status: action ? 'applied' : 'fallback' });
    }
    return { context: working, trace };
  }

  private apply(current: ContextSnapshot, patch: ContextPatch | null): ContextSnapshot {
    if (!patch) return current;
    if (patch.op === 'append') return { ...current, sections: [...current.sections, patch.value] };
    if (patch.op === 'replace' && patch.sections.every((value) => typeof value === 'string')) return { ...current, sections: [...patch.sections] };
    if (patch.op === 'filter' && patch.indexes.every((index) => Number.isInteger(index) && index >= 0 && index < current.sections.length)) {
      return { ...current, sections: patch.indexes.map((index) => current.sections[index]!) };
    }
    throw new Error('HOOK_CONTEXT_PATCH_INVALID');
  }
}
