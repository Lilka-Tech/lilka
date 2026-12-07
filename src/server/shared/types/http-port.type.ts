import { Dispatcher } from 'undici';

export interface HttpRequestOptions {
  url: string;
  body?: unknown;
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean>;
  timeout?: number;
  /** Caller-provided abort signal, combined with the timeout-derived signal (if any). */
  signal?: AbortSignal;
  failureLogLevel?: 'error' | 'debug';
  responseType?: 'auto' | 'arrayBuffer' | 'json' | 'text';
  /** Resolve and block private/loopback destinations, including every redirect hop. */
  assertPublicDestination?: boolean;
}

export interface HttpResponse<T> {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: T;
}

export type UndiciRequestOptions = Omit<Dispatcher.RequestOptions, 'origin' | 'path' | 'method'> &
  Partial<Pick<Dispatcher.RequestOptions, 'method'>> & { maxRedirections?: number };
