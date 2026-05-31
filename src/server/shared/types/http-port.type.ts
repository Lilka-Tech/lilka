import { Dispatcher } from 'undici';

export interface HttpRequestOptions {
  url: string;
  body?: unknown;
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean>;
  timeout?: number;
  failureLogLevel?: 'error' | 'debug';
  responseType?: 'auto' | 'arrayBuffer' | 'json' | 'text';
}

export interface HttpResponse<T> {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: T;
}

export type UndiciRequestOptions = Omit<Dispatcher.RequestOptions, 'origin' | 'path' | 'method'> &
  Partial<Pick<Dispatcher.RequestOptions, 'method'>> & { maxRedirections?: number };
