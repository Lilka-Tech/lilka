export interface HttpRequestOptions {
  url: string;
  body?: unknown;
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean>;
  timeout?: number;
  failureLogLevel?: 'error' | 'debug';
}

export interface HttpResponse<T> {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: T;
}
