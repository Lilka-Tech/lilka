export interface CloudCanaryClientOptions {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof globalThis.fetch;
}

interface CloudRunStatus {
  id: string;
  status: string;
}

/** Minimal internal client used only by the deployment canary. */
export class CloudCanaryClient {
  private readonly fetcher: typeof globalThis.fetch;

  constructor(private readonly options: CloudCanaryClientOptions) {
    this.fetcher = options.fetch ?? globalThis.fetch;
  }

  createRun(input: { deploymentId: string; payload: unknown }, idempotencyKey: string): Promise<CloudRunStatus> {
    return this.request('/v1/runs', {
      method: 'POST',
      body: JSON.stringify(input),
      headers: { 'idempotency-key': idempotencyKey },
    });
  }

  getRun(id: string): Promise<CloudRunStatus> {
    return this.request(`/v1/runs/${encodeURIComponent(id)}`);
  }

  async waitForRun(id: string, options: { intervalMs?: number; timeoutMs?: number } = {}): Promise<CloudRunStatus> {
    const started = Date.now();
    const timeout = options.timeoutMs ?? 60_000;
    while (Date.now() - started < timeout) {
      const run = await this.getRun(id);
      if (['succeeded', 'failed', 'cancelled', 'timed_out'].includes(run.status)) return run;
      await new Promise((resolve) => setTimeout(resolve, options.intervalMs ?? 1_000));
    }
    throw new Error(`Cloud canary run ${id} did not finish within ${timeout}ms`);
  }

  private async request(path: string, init: RequestInit = {}): Promise<CloudRunStatus> {
    const response = await this.fetcher(`${this.options.baseUrl.replace(/\/$/, '')}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.options.apiKey}`,
        'content-type': 'application/json',
        ...init.headers,
      },
    });
    const body = (await response.json()) as CloudRunStatus | { error?: { code?: string; message?: string; correlationId?: string } };
    if (!response.ok) {
      const error = 'error' in body ? body.error : undefined;
      const detail = [error?.code, error?.message, error?.correlationId].filter(Boolean).join(': ');
      throw new Error(`Cloud canary request failed (${response.status})${detail ? `: ${detail}` : ''}`);
    }
    return body as CloudRunStatus;
  }
}
