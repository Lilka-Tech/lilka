import type { Result } from '@/server/shared/types/result-helper.type';
import type { HttpFetchOptions, HttpFetchResponse } from '../types/tool.types';

export abstract class HttpFetchContract {
  abstract fetch(options: HttpFetchOptions, abortSignal?: AbortSignal): Promise<Result<HttpFetchResponse>>;
}
