/** One visible-window activity source shared by chat and subagent observers. */
export class SharedGenerationActivityManager {
  private subscribers = new Set<{
    ids: Set<string>;
    snapshot: ReadonlySet<string>;
    listener: (value: ReadonlySet<string>) => void;
  }>();
  private active = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private queued = false;
  private rerun = false;
  private attached = false;
  private epoch = 0;
  private requestController: AbortController | null = null;
  readonly stats = { requests: 0, notifications: 0 };
  constructor(
    private readonly load: (ids: string[], signal?: AbortSignal) => Promise<string[]>,
    private readonly options: {
      visible?: () => boolean;
      setTimer?: typeof setTimeout;
      clearTimer?: typeof clearTimeout;
      idleMs?: number;
      activeMs?: number;
    } = {},
  ) {}
  private visible = () => this.options.visible?.() ?? (typeof document === 'undefined' || !document.hidden);
  private clear = () => {
    if (this.timer !== null) (this.options.clearTimer ?? clearTimeout)(this.timer);
    this.timer = null;
  };
  private ids() {
    return [...new Set([...this.subscribers].flatMap((entry) => [...entry.ids]))].sort();
  }
  private publish() {
    for (const entry of this.subscribers) {
      const next = new Set([...this.active].filter((id) => entry.ids.has(id)));
      if (next.size === entry.snapshot.size && [...next].every((id) => entry.snapshot.has(id))) continue;
      entry.snapshot = next;
      this.stats.notifications++;
      entry.listener(next);
    }
  }
  private onVisibility = () => {
    this.clear();
    this.epoch++;
    this.requestController?.abort();
    if (this.visible()) this.refresh();
  };
  private attach() {
    if (this.attached || typeof document === 'undefined') return;
    this.attached = true;
    document.addEventListener('visibilitychange', this.onVisibility);
    globalThis.window?.addEventListener('online', this.onVisibility);
    globalThis.window?.addEventListener('focus', this.onVisibility);
  }
  private detach() {
    if (!this.attached) return;
    this.attached = false;
    document.removeEventListener('visibilitychange', this.onVisibility);
    globalThis.window?.removeEventListener('online', this.onVisibility);
    globalThis.window?.removeEventListener('focus', this.onVisibility);
  }
  subscribe(ids: string[], listener: (value: ReadonlySet<string>) => void, initial: ReadonlySet<string> = new Set()) {
    const entry = {
      ids: new Set(ids.filter(Boolean)),
      snapshot: new Set<string>() as ReadonlySet<string>,
      listener,
    };
    if (!entry.ids.size) return () => {};
    entry.snapshot = new Set([...initial].filter((id) => entry.ids.has(id)));
    this.subscribers.add(entry);
    this.attach();
    this.refresh();
    return () => {
      this.subscribers.delete(entry);
      if (!this.subscribers.size) {
        this.clear();
        this.epoch++;
        this.requestController?.abort();
        this.active.clear();
        this.rerun = false;
        this.detach();
      }
    };
  }
  inspect() {
    return {
      observers: this.subscribers.size,
      activeIds: this.active.size,
      timers: this.timer === null ? 0 : 1,
      inFlight: this.inFlight,
    };
  }
  hint(conversationId: string) {
    if ([...this.subscribers].some((entry) => entry.ids.has(conversationId))) this.refresh();
  }
  refresh() {
    this.clear();
    if (!this.visible() || !this.subscribers.size) return;
    if (this.inFlight) {
      this.rerun = true;
      return;
    }
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      void this.read();
    });
  }
  private async read() {
    if (this.inFlight || !this.visible() || !this.subscribers.size) return;
    const ids = this.ids();
    if (!ids.length) return;
    const epoch = this.epoch;
    this.inFlight = true;
    this.rerun = false;
    const controller = new AbortController();
    this.requestController = controller;
    try {
      const active: string[] = [];
      let cancelled = false;
      for (let offset = 0; offset < ids.length; offset += 500) {
        if (!this.visible() || epoch !== this.epoch || !this.subscribers.size) {
          cancelled = true;
          break;
        }
        this.stats.requests++;
        active.push(...(await this.load(ids.slice(offset, offset + 500), controller.signal)));
      }
      if (!cancelled && epoch === this.epoch && this.visible()) {
        const queried = new Set(ids);
        const current = new Set(this.ids());
        this.active = new Set(
          [...this.active]
            .filter((id) => !queried.has(id))
            .concat(active)
            .filter((id) => current.has(id)),
        );
        this.publish();
      }
    } catch {
      /* A failed read never means a generation finished. Reconcile on the next opportunity. */
    } finally {
      this.inFlight = false;
      if (this.requestController === controller) this.requestController = null;
    }
    if (!this.visible() || !this.subscribers.size) return;
    if (this.rerun) {
      this.rerun = false;
      this.refresh();
      return;
    }
    this.timer = (this.options.setTimer ?? setTimeout)(
      () => {
        this.timer = null;
        this.refresh();
      },
      this.active.size ? (this.options.activeMs ?? 1500) : (this.options.idleMs ?? 15000),
    );
  }
}
