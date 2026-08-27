import { createHmac, timingSafeEqual } from 'node:crypto';

export class LilkaCloudError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly correlationId?: string,
  ) {
    super(message);
  }
}

export interface LilkaCloudClientOptions {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof globalThis.fetch;
}
export class LilkaCloudClient {
  private readonly fetcher: typeof globalThis.fetch;
  constructor(private readonly options: LilkaCloudClientOptions) {
    this.fetcher = options.fetch ?? globalThis.fetch;
  }
  createRun(input: { deploymentId: string; payload: unknown }, idempotencyKey: string) {
    return this.request<{ id: string; status: string }>('/v1/runs', {
      method: 'POST',
      body: JSON.stringify(input),
      headers: { 'idempotency-key': idempotencyKey },
    });
  }
  getRun(id: string) {
    return this.request<{ id: string; status: string }>(`/v1/runs/${encodeURIComponent(id)}`);
  }
  cancelRun(id: string) {
    return this.request<{ id: string; status: string }>(`/v1/runs/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
  }
  async waitForRun(id: string, options: { intervalMs?: number; timeoutMs?: number } = {}) {
    const started = Date.now();
    const timeout = options.timeoutMs ?? 60_000;
    while (Date.now() - started < timeout) {
      const run = await this.getRun(id);
      if (['succeeded', 'failed', 'cancelled', 'timed_out'].includes(run.status)) return run;
      await new Promise((resolve) => setTimeout(resolve, options.intervalMs ?? 1_000));
    }
    throw new LilkaCloudError(408, 'poll_timeout', `Run ${id} did not finish in time`);
  }
  private async request<T>(path: string, init: RequestInit = {}) {
    const response = await this.fetcher(`${this.options.baseUrl.replace(/\/$/, '')}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${this.options.apiKey}`, 'content-type': 'application/json', ...init.headers },
    });
    const body = (await response.json()) as unknown;
    if (!response.ok) {
      const envelope = isErrorEnvelope(body) ? body.error : undefined;
      throw new LilkaCloudError(response.status, envelope?.code ?? 'request_failed', envelope?.message ?? response.statusText, envelope?.correlationId);
    }
    return body as T;
  }
}

function isErrorEnvelope(value: unknown): value is { error: { code?: string; message?: string; correlationId?: string } } {
  return typeof value === 'object' && value !== null && 'error' in value && typeof value.error === 'object' && value.error !== null;
}

export function verifyLilkaCallback(input: {
  rawBody: string | Uint8Array;
  signature: string;
  timestamp: string;
  secret: string;
  toleranceSeconds?: number;
  now?: Date;
}) {
  const timestampMs = Number(input.timestamp) * 1_000;
  if (!Number.isFinite(timestampMs) || Math.abs((input.now ?? new Date()).getTime() - timestampMs) > (input.toleranceSeconds ?? 300) * 1_000) return false;
  const body = typeof input.rawBody === 'string' ? input.rawBody : Buffer.from(input.rawBody).toString('utf8');
  const expected = createHmac('sha256', input.secret).update(`${input.timestamp}.${body}`).digest('hex');
  const supplied = input.signature.replace(/^v1=/, '');
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}
