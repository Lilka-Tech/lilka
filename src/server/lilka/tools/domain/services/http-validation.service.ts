import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

const BLOCKED_IP_RANGES = [/^127\./, /^10\./, /^172\.(1[6-9]|2[0-9]|3[0-1])\./, /^192\.168\./, /^::1$/, /^localhost$/i, /^0\.0\.0\.0$/];

const ALLOWED_PROTOCOLS = ['http:', 'https:'];

@Injectable()
export class HttpValidationService {
  constructor(
    @InjectPinoLogger(HttpValidationService.name)
    private readonly logger: PinoLogger,
  ) {}

  validateUrl(urlString: string): URL {
    this.logger.debug({ length: urlString?.length ?? 0 }, 'Validating URL');
    if (!urlString) {
      throw new Error('URL is required');
    }

    let url: URL;
    try {
      url = new URL(urlString);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Invalid URL: ${message}`);
    }

    if (!ALLOWED_PROTOCOLS.includes(url.protocol)) {
      throw new Error(`Protocol ${url.protocol} is not allowed. Only http: and https: are supported.`);
    }

    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '::1') {
      throw new Error('Requests to localhost or loopback addresses are not allowed');
    }

    const ipMatch = url.hostname.match(/^(\d{1,3}\.){3}\d{1,3}$/);
    if (ipMatch) {
      const ip = ipMatch[0];
      const isBlocked = BLOCKED_IP_RANGES.some((regex) => regex.test(ip));
      if (isBlocked) {
        throw new Error(`Requests to private IP addresses (${ip}) are not allowed`);
      }
      const octets = ip.split('.').map(Number);
      if (octets.some((octet) => octet > 255)) {
        throw new Error('Invalid IP address');
      }
    }

    if (url.hostname.includes(':') && url.hostname !== url.hostname.replace(/^\[|\]$/g, '')) {
      throw new Error('IPv6 addresses are not supported');
    }

    return url;
  }

  validateHeaders(headers: Record<string, string>): void {
    this.logger.debug({ count: headers ? Object.keys(headers).length : 0 }, 'Validating headers');
    if (!headers) return;

    Object.entries(headers).forEach(([key, value]) => {
      if (!key || !value) {
        throw new Error('Header keys and values must be non-empty strings');
      }
      if (value.includes('\n') || value.includes('\r')) {
        throw new Error('Invalid header value: contains newline characters');
      }
      if (!/^[^\r\n]+$/.test(key)) {
        throw new Error('Invalid header name');
      }
    });
  }

  truncateResponse(text: string, maxLength: number = 100000): string {
    this.logger.debug({ length: text.length, maxLength }, 'Truncating response');
    return text.length > maxLength ? `${text.substring(0, maxLength)}\n... [TRUNCATED - response exceeded ${maxLength} characters]` : text;
  }
}
