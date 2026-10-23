import { Injectable, RequestMethod } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type Dispatcher, request } from 'undici';
import { ResultHelper } from '../../helpers/result.helper';
import { HttpRequestOptions, HttpResponse, UndiciRequestOptions } from '../../types/http-port.type';
import { Result } from '../../types/result-helper.type';

@Injectable()
export class HttpPort {
  constructor(
    @InjectPinoLogger(HttpPort.name)
    private readonly logger: PinoLogger,
  ) {}

  get<T>(options: HttpRequestOptions): Promise<Result<HttpResponse<T>>> {
    return this.makeRequest<T>(RequestMethod.GET, options);
  }

  post<T>(options: HttpRequestOptions): Promise<Result<HttpResponse<T>>> {
    return this.makeRequest<T>(RequestMethod.POST, options);
  }

  put<T>(options: HttpRequestOptions): Promise<Result<HttpResponse<T>>> {
    return this.makeRequest<T>(RequestMethod.PUT, options);
  }

  patch<T>(options: HttpRequestOptions): Promise<Result<HttpResponse<T>>> {
    return this.makeRequest<T>(RequestMethod.PATCH, options);
  }

  delete<T>(options: HttpRequestOptions): Promise<Result<HttpResponse<T>>> {
    return this.makeRequest<T>(RequestMethod.DELETE, options);
  }

  private async makeRequest<T>(method: RequestMethod, options: HttpRequestOptions): Promise<Result<HttpResponse<T>>> {
    const url = this.buildUrlWithQuery(options.url, options.query);

    this.logRequest(method, url, options);

    const [response, error] = await ResultHelper.execute(() => request(url, this.buildRequestOptions(method, options)));

    if (error || !response) {
      return this.handleFailure<T>(url, options, error);
    }

    try {
      return await this.handleSuccess<T>(response, options);
    } catch (error) {
      return this.handleFailure<T>(url, options, error instanceof Error ? error : new Error(String(error)));
    }
  }

  private buildRequestOptions(method: RequestMethod, options: HttpRequestOptions): UndiciRequestOptions {
    return {
      method: this.getHttpMethodName(method),
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
      body: this.stringifyBody(options.body),
      signal: this.combineSignals(options.signal, this.createTimeoutSignal(options.timeout)),
      maxRedirections: 5,
    };
  }

  private combineSignals(callerSignal?: AbortSignal, timeoutSignal?: AbortSignal): AbortSignal | undefined {
    if (callerSignal && timeoutSignal) return AbortSignal.any([callerSignal, timeoutSignal]);
    return callerSignal ?? timeoutSignal;
  }

  private getHttpMethodName(method: RequestMethod): string {
    return RequestMethod[method];
  }

  private async handleSuccess<T>(response: Dispatcher.ResponseData, options: HttpRequestOptions): Promise<Result<HttpResponse<T>>> {
    const body = await this.parseResponseBody<T>(response, options.responseType ?? 'auto');

    this.logger.debug({ statusCode: response.statusCode }, 'HTTP response');

    const result: HttpResponse<T> = {
      statusCode: response.statusCode,
      headers: response.headers as Record<string, string | string[] | undefined>,
      body,
    };

    this.logResponse(result);

    return [result, null];
  }

  private handleFailure<T>(url: string, options: HttpRequestOptions, error: Error | null): Result<HttpResponse<T>> {
    const failure = error ?? new Error('HTTP request failed');

    this.logger[options.failureLogLevel ?? 'error']({ error: failure, url }, 'HTTP request failed');

    return [null, failure];
  }

  private buildUrlWithQuery(baseUrl: string, query?: Record<string, string | number | boolean>): string {
    if (!query || Object.keys(query).length === 0) {
      return baseUrl;
    }

    const url = new URL(baseUrl);

    for (const [key, value] of Object.entries(query)) {
      url.searchParams.append(key, String(value));
    }

    return url.toString();
  }

  private async parseResponseBody<T>(response: Dispatcher.ResponseData, responseType: HttpRequestOptions['responseType']): Promise<T> {
    if (responseType === 'arrayBuffer') {
      return (await response.body.arrayBuffer()) as T;
    }

    const text = await response.body.text();

    if (!text) {
      return null as T;
    }

    if (responseType === 'text') {
      return text as T;
    }

    try {
      return JSON.parse(text) as T;
    } catch {
      if (responseType === 'json') {
        throw new Error('Invalid JSON response body');
      }
      return text as T;
    }
  }

  private stringifyBody(body: unknown): string | undefined {
    if (body === undefined || body === null) {
      return undefined;
    }

    if (typeof body === 'string') {
      return body;
    }

    return JSON.stringify(body);
  }

  private createTimeoutSignal(timeout?: number): AbortSignal | undefined {
    if (!timeout || timeout <= 0) {
      return undefined;
    }

    return AbortSignal.timeout(timeout);
  }

  private logRequest(method: RequestMethod, url: string, options: HttpRequestOptions): void {
    this.logger.debug(
      {
        method: this.getHttpMethodName(method),
        url,
        hasBody: options.body !== undefined && options.body !== null,
        hasHeaders: Boolean(options.headers),
        hasQuery: Boolean(options.query),
        timeout: options.timeout,
      },
      'HTTP request',
    );
  }

  private logResponse<T>(response: HttpResponse<T>): void {
    this.logger.debug(
      {
        statusCode: response.statusCode,
        headers: response.headers,
        hasBody: response.body !== undefined && response.body !== null,
      },
      'HTTP response',
    );
  }
}
