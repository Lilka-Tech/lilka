/** Observed stream timings, never inferred from characters or tool wall time. */
export class GenerationMetrics {
  private sentAt?: number;
  private firstDeltaAt?: number;
  private stepFirst?: number;
  private stepLast?: number;
  private stepToolInputs = new Set<string>();
  private incomplete = false;
  private outputTokens = 0;
  private intervalMs = 0;
  private measuredSteps = 0;

  constructor(private readonly now: () => number = () => performance.now()) {}

  sent() {
    this.sentAt ??= this.now();
  }

  capture(part: { type: string; text?: string; delta?: string; id?: string; toolCallId?: string; usage?: { outputTokens?: number } }) {
    const at = this.now();
    if (part.type === 'start-step') {
      if (this.stepFirst !== undefined) this.incomplete = true;
      this.stepFirst = this.stepLast = undefined;
      this.stepToolInputs.clear();
    }
    if (['text-delta', 'reasoning-delta', 'tool-input-delta'].includes(part.type) && (part.text || part.delta)) {
      this.firstDeltaAt ??= at;
      this.stepFirst ??= at;
      this.stepLast = at;
      if (part.type === 'tool-input-delta' && part.id) this.stepToolInputs.add(part.id);
    }
    // A complete call without streamed arguments has unmeasured output tokens.
    if (part.type === 'tool-call' && (!part.toolCallId || !this.stepToolInputs.has(part.toolCallId))) this.incomplete = true;
    if (part.type === 'finish-step') {
      const tokens = part.usage?.outputTokens;
      const interval = this.stepFirst !== undefined && this.stepLast !== undefined ? this.stepLast - this.stepFirst : 0;
      if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens < 0 || interval <= 0) this.incomplete = true;
      else {
        this.outputTokens += tokens;
        this.intervalMs += interval;
        this.measuredSteps++;
      }
      this.stepFirst = this.stepLast = undefined;
    }
  }

  result() {
    const measured = !this.incomplete && this.stepFirst === undefined && this.measuredSteps > 0;
    return {
      version: 1,
      source: 'lilka-observed-ai-stream',
      tokenSource: 'provider-step-usage',
      ...(this.sentAt !== undefined && this.firstDeltaAt !== undefined && this.firstDeltaAt >= this.sentAt
        ? { timeToFirstDeltaMs: this.firstDeltaAt - this.sentAt }
        : {}),
      ...(measured
        ? {
            outputTokens: this.outputTokens,
            generationIntervalMs: this.intervalMs,
            outputTokensPerSecond: this.outputTokens / (this.intervalMs / 1000),
            measuredSteps: this.measuredSteps,
          }
        : {}),
    };
  }
}
