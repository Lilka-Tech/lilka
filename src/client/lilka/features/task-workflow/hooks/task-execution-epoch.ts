/** Bounded tombstones: saturation fails closed for unknown epochs until resubscription. */
export class TaskExecutionEpochFence {
  private current: string | null = null;
  private readonly retired = new Set<string>();
  accept(value: unknown): boolean {
    if (typeof value !== 'string' || !value) return true;
    if (value.length > 256 || this.retired.has(value)) return false;
    if (value === this.current) return true;
    if (this.current) {
      if (this.retired.size >= 64) return false;
      this.retired.add(this.current);
    }
    this.current = value;
    return true;
  }
}
