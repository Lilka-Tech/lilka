import { Injectable, RequestMethod } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type Dispatcher, request } from 'undici';
import { ResultHelper } from '../../helpers/result.helper';
import { assertPublicHostname } from '../../security/public-egress.helper';
import { HttpRequestOptions, HttpResponse, UndiciRequestOptions } from '../../types/http-port.type';
import { Result } from '../../types/result-helper.type';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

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
    let url = this.buildUrlWithQuery(options.url, options.query);
    let currentMethod = method;

    for (let redirect = 0; ; redirect++) {
      this.logRequest(currentMethod, url, options);

      const destinationError = await this.publicDestinationError(url, options);
      if (destinationError) return this.handleFailure<T>(url, options, destinationError);

      const [response, error] = await ResultHelper.execute(() =>
        request(url, this.buildRequestOptions(currentMethod, options, options.assertPublicDestination)),
      );

      if (error || !response) return this.handleFailure<T>(url, options, error);
      if (!options.assertPublicDestination || !REDIRECT_STATUSES.has(response.statusCode)) return this.settleSuccess<T>(response, options, url);

      // Redirects are followed manually only for public-destination requests so
      // every hop is re-validated against private/loopback address ranges.
      const target = await this.redirectTarget(response, url, redirect);
      if (target instanceof Error) return this.handleFailure<T>(url, options, target);
      currentMethod = target.method ?? currentMethod;
      url = target.url;
    }
  }

  private async publicDestinationError(url: string, options: HttpRequestOptions): Promise<Error | null> {
    if (!options.assertPublicDestination) return null;
    try {
      await assertPublicHostname(new URL(url).hostname);
      return null;
    } catch (error) {
      return error instanceof Error ? error : new Error(String(error));
    }
  }

  private async settleSuccess<T>(response: Dispatcher.ResponseData, options: HttpRequestOptions, url: string): Promise<Result<HttpResponse<T>>> {
    try {
      return await this.handleSuccess<T>(response, options);
    } catch (failure) {
      return this.handleFailure<T>(url, options, failure instanceof Error ? failure : new Error(String(failure)));
    }
  }

  private async redirectTarget(
    response: Dispatcher.ResponseData,
    currentUrl: string,
    redirect: number,
  ): Promise<{ url: string; method?: RequestMethod } | Error> {
    const location = response.headers.location;
    await response.body.dump().catch(() => undefined);
    if (!location) return new Error('Redirect response without Location header');
    if (redirect >= 5) return new Error('Too many redirects');

    let next: URL;
    try {
      next = new URL(String(location), currentUrl);
    } catch {
      return new Error('Invalid redirect Location header');
    }
    if (next.protocol !== 'http:' && next.protocol !== 'https:') return new Error(`Redirect to unsupported protocol ${next.protocol}`);

    const method = response.statusCode === 303 || response.statusCode === 301 || response.statusCode === 302 ? RequestMethod.GET : undefined;
    return { url: next.toString(), method };
  }

  private buildRequestOptions(method: RequestMethod, options: HttpRequestOptions, disableRedirects = false): UndiciRequestOptions {
    return {
      method: this.getHttpMethodName(method),
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
      body: this.stringifyBody(options.body),
      signal: this.combineSignals(options.signal, this.createTimeoutSignal(options.timeout)),
      maxRedirections: disableRedirects ? 0 : 5,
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
