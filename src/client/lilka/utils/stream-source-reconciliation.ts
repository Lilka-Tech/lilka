type SourceCursor = { sourceEnd: number; textEnd?: number };
type Decision = { event: Record<string, unknown>; duplicate: boolean; gap: boolean; commit: () => void };
/** Constant-size source watermarks; offsets are backend UTF-16 units, never UTF-8 bytes. */
export class StreamSourceReconciler {
  private cursors = new Map<string, SourceCursor>();
  prepare(event: Record<string, unknown>): Decision {
    const source = event.journalSource as Record<string, unknown> | undefined;
    const noop = () => {};
    if (!source || typeof source.streamKey !== 'string' || typeof source.sourceStart !== 'number' || typeof source.sourceEnd !== 'number')
      return { event, duplicate: false, gap: false, commit: noop };
    if (
      !Number.isSafeInteger(source.sourceStart) ||
      !Number.isSafeInteger(source.sourceEnd) ||
      (source.sourceStart as number) < 0 ||
      (source.sourceEnd as number) <= (source.sourceStart as number) ||
      source.streamKey.length > 128
    )
      return { event, duplicate: false, gap: true, commit: noop };
    const key = source.streamKey;
    const previous = this.cursors.get(key);
    if (previous && source.sourceEnd <= previous.sourceEnd) return { event, duplicate: true, gap: false, commit: noop };
    let gap = previous ? source.sourceStart > previous.sourceEnd : source.sourceStart !== 0;
    let normalized = event;
    const textKey =
      typeof event.text === 'string' ? 'text' : typeof event.textDelta === 'string' ? 'textDelta' : typeof event.delta === 'string' ? 'delta' : null;
    if (textKey && typeof source.textStart === 'number' && typeof source.textEnd === 'number') {
      const text = event[textKey] as string;
      if (source.textEnd - source.textStart !== text.length) gap = true;
      const overlap = previous?.textEnd === undefined ? 0 : Math.max(0, previous.textEnd - source.textStart);
      if (overlap > text.length) gap = true;
      else if (overlap)
        normalized = { ...event, [textKey]: text.slice(overlap), journalSource: { ...source, sourceStart: previous!.sourceEnd, textStart: previous!.textEnd } };
    } else if (previous && source.sourceStart < previous.sourceEnd) gap = true;
    if (!previous && this.cursors.size >= 128) gap = true;
    return {
      event: normalized,
      duplicate: false,
      gap,
      commit: () => {
        if (!previous && this.cursors.size >= 128) this.cursors.delete(this.cursors.keys().next().value!);
        this.cursors.set(key, { sourceEnd: source.sourceEnd as number, textEnd: typeof source.textEnd === 'number' ? source.textEnd : previous?.textEnd });
      },
    };
  }
  inspect() {
    return this.cursors.size;
  }
}
