import type { Result } from '@/server/shared/types/result-helper.type';

export type HttpFetchMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';

export interface HttpFetchOptions {
  url: string;
  method?: HttpFetchMethod;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface HttpFetchResponse {
  status: number;
  body: string;
}

/**
 * Domain contract for HTTP fetching from the tools module.
 *
 * Abstract class is used as a DI token (runtime-available), per hexagonal
 * architecture guidelines. Adapters extend this contract, never implement it.
 */
export abstract class HttpFetchContract {
  abstract fetch(options: HttpFetchOptions): Promise<Result<HttpFetchResponse>>;
}
