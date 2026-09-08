import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { ConnectorProviderContract, type ConnectorProviderMeta } from '../contracts/connector-provider.interface';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

@Injectable()
export class GmailConnector extends ConnectorProviderContract {
  readonly meta: ConnectorProviderMeta = {
    slug: 'gmail',
    displayName: 'Gmail',
    icon: 'mail',
    category: 'email',
    authMethods: ['oauth'],
    description: 'Conecta com o Gmail para ler, enviar e buscar emails.',
  };

  constructor(
    @InjectPinoLogger(GmailConnector.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  private headers(accessToken: string): Record<string, string> {
    return {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    };
  }

  private async gmailFetch(method: string, path: string, accessToken: string, body?: Record<string, unknown>): Promise<unknown> {
    const url = `${GMAIL_API_BASE}${path}`;
    this.logger.info(`Gmail API ${method} ${path}`);

    const res = await fetch(url, {
      method,
      headers: this.headers(accessToken),
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      const errorBody = await res.text();
      this.logger.error(`Gmail API error ${res.status}: ${errorBody}`);
      throw new Error(`Gmail API error ${res.status}: ${errorBody}`);
    }

    return res.json();
  }

  /**
   * Encodes a string to base64url format (RFC 4648 §5), required by the Gmail API
   * for raw message payloads.
   */
  private base64urlEncode(str: string): string {
    const encoded = Buffer.from(str, 'utf-8').toString('base64');
    return encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /**
   * Builds an RFC 2822 compliant email message string.
   */
  private buildRfc2822Message(params: {
    to: string;
    subject: string;
    body: string;
    cc?: string;
    bcc?: string;
    inReplyTo?: string;
    references?: string;
  }): string {
    const lines: string[] = [];
    lines.push(`To: ${params.to}`);
    if (params.cc) lines.push(`Cc: ${params.cc}`);
    if (params.bcc) lines.push(`Bcc: ${params.bcc}`);
    lines.push(`Subject: ${params.subject}`);
    if (params.inReplyTo) {
      lines.push(`In-Reply-To: ${params.inReplyTo}`);
      lines.push(`References: ${params.references || params.inReplyTo}`);
    }
    lines.push('Content-Type: text/plain; charset="UTF-8"');
    lines.push('MIME-Version: 1.0');
    lines.push('');
    lines.push(params.body);
    return lines.join('\r\n');
  }

  /**
   * Extracts a plain-text body from a Gmail message payload.
   */
  private extractPlainTextBody(payload: any): string {
    if (!payload) return '';

    // Direct body
    if (payload.mimeType === 'text/plain' && payload.body?.data) {
      return Buffer.from(payload.body.data, 'base64').toString('utf-8');
    }

    // Multipart: recurse through parts
    if (payload.parts) {
      for (const part of payload.parts) {
        const text = this.extractPlainTextBody(part);
        if (text) return text;
      }
    }

    return '';
  }

  /**
   * Extracts header value by name from a Gmail message payload.
   */
  private getHeader(headers: Array<{ name: string; value: string }>, name: string): string | undefined {
    return headers?.find((h: { name: string }) => h.name.toLowerCase() === name.toLowerCase())?.value;
  }

  getToolDefinitions(context: { connectorId: string; accessToken?: string }): ToolDefinition[] {
    const { accessToken } = context;

    return [
      {
        name: 'gmail_list_messages',
        readOnly: true,
        description:
          'List recent email messages from the Gmail inbox. Returns message IDs, snippet previews, and thread IDs. Use with maxResults to control pagination. Optionally filter by label.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            maxResults: {
              type: 'number',
              description: 'Maximum number of messages to return (1-500). Defaults to 20.',
            },
            labelIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'Optional label IDs to filter messages (e.g., "INBOX", "UNREAD", "STARRED").',
            },
            pageToken: {
              type: 'string',
              description: 'Page token from a previous response for pagination.',
            },
          },
        },
        execute: async (args: { maxResults?: number; labelIds?: string[]; pageToken?: string }) => {
          if (!accessToken) throw new Error('Gmail access token is required');
          try {
            const params = new URLSearchParams();
            if (args.maxResults) params.set('maxResults', String(args.maxResults));
            if (args.labelIds) params.set('labelIds', args.labelIds.join(','));
            if (args.pageToken) params.set('pageToken', args.pageToken);
            const query = params.toString();
            return await this.gmailFetch('GET', `/messages${query ? `?${query}` : ''}`, accessToken);
          } catch (error) {
            this.logger.error(`gmail_list_messages failed: ${error}`);
            throw new Error(`Failed to list Gmail messages: ${(error as Error).message}`);
          }
        },
      },
      {
        name: 'gmail_read_message',
        readOnly: true,
        description:
          'Read a specific email message by its ID. Returns the full message including subject, from, to, date headers, and the plain-text body content. Useful after listing messages to get the full content.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            message_id: {
              type: 'string',
              description: 'The ID of the Gmail message to read.',
            },
          },
          required: ['message_id'],
        },
        execute: async (args: { message_id: string }) => {
          if (!accessToken) throw new Error('Gmail access token is required');
          try {
            const message: any = await this.gmailFetch('GET', `/messages/${args.message_id}?format=full`, accessToken);

            const headers = message.payload?.headers || [];
            const body = this.extractPlainTextBody(message.payload);

            return {
              id: message.id,
              threadId: message.threadId,
              subject: this.getHeader(headers, 'Subject') || '(no subject)',
              from: this.getHeader(headers, 'From') || '',
              to: this.getHeader(headers, 'To') || '',
              date: this.getHeader(headers, 'Date') || '',
              messageId: this.getHeader(headers, 'Message-ID') || '',
              snippet: message.snippet || '',
              body,
              labelIds: message.labelIds || [],
            };
          } catch (error) {
            this.logger.error(`gmail_read_message failed: ${error}`);
            throw new Error(`Failed to read Gmail message: ${(error as Error).message}`);
          }
        },
      },
      {
        name: 'gmail_send_message',
        readOnly: false,
        description:
          'Compose and send a new email via Gmail. Provide the recipient address, subject line, and message body in plain text. Optionally include CC and BCC recipients.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            to: {
              type: 'string',
              description: 'Recipient email address.',
            },
            subject: {
              type: 'string',
              description: 'Email subject line.',
            },
            body: {
              type: 'string',
              description: 'Email body in plain text.',
            },
            cc: {
              type: 'string',
              description: 'Optional CC recipients (comma-separated email addresses).',
            },
            bcc: {
              type: 'string',
              description: 'Optional BCC recipients (comma-separated email addresses).',
            },
          },
          required: ['to', 'subject', 'body'],
        },
        execute: async (args: { to: string; subject: string; body: string; cc?: string; bcc?: string }) => {
          if (!accessToken) throw new Error('Gmail access token is required');
          try {
            const rawMessage = this.buildRfc2822Message({
              to: args.to,
              subject: args.subject,
              body: args.body,
              cc: args.cc,
              bcc: args.bcc,
            });
            const encoded = this.base64urlEncode(rawMessage);
            return await this.gmailFetch('POST', '/messages/send', accessToken, { raw: encoded });
          } catch (error) {
            this.logger.error(`gmail_send_message failed: ${error}`);
            throw new Error(`Failed to send Gmail message: ${(error as Error).message}`);
          }
        },
      },
      {
        name: 'gmail_reply_message',
        readOnly: false,
        description:
          'Reply to an existing email thread. Reads the original message to extract headers (Message-ID, Subject, From) and sends a properly threaded reply with In-Reply-To and References headers.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            message_id: {
              type: 'string',
              description: 'The ID of the message to reply to.',
            },
            body: {
              type: 'string',
              description: 'The reply body in plain text.',
            },
          },
          required: ['message_id', 'body'],
        },
        execute: async (args: { message_id: string; body: string }) => {
          if (!accessToken) throw new Error('Gmail access token is required');
          try {
            // Fetch original message to get threading headers
            const original: any = await this.gmailFetch(
              'GET',
              `/messages/${args.message_id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Message-ID`,
              accessToken,
            );

            const headers = original.payload?.headers || [];
            const originalMessageId = this.getHeader(headers, 'Message-ID') || '';
            const originalSubject = this.getHeader(headers, 'Subject') || '';
            const originalFrom = this.getHeader(headers, 'From') || '';

            const subject = originalSubject.startsWith('Re:') ? originalSubject : `Re: ${originalSubject}`;

            const rawMessage = this.buildRfc2822Message({
              to: originalFrom,
              subject,
              body: args.body,
              inReplyTo: originalMessageId,
              references: originalMessageId,
            });

            const encoded = this.base64urlEncode(rawMessage);
            return await this.gmailFetch('POST', '/messages/send', accessToken, {
              raw: encoded,
              threadId: original.threadId,
            });
          } catch (error) {
            this.logger.error(`gmail_reply_message failed: ${error}`);
            throw new Error(`Failed to reply to Gmail message: ${(error as Error).message}`);
          }
        },
      },
      {
        name: 'gmail_search',
        readOnly: true,
        description:
          'Search Gmail messages using Gmail search syntax (same operators as the Gmail web UI). Supports queries like "from:user@example.com", "is:unread", "subject:meeting", "has:attachment", date ranges, etc.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Gmail search query string using Gmail search operators.',
            },
            maxResults: {
              type: 'number',
              description: 'Maximum number of results to return (1-500). Defaults to 20.',
            },
          },
          required: ['query'],
        },
        execute: async (args: { query: string; maxResults?: number }) => {
          if (!accessToken) throw new Error('Gmail access token is required');
          try {
            const params = new URLSearchParams({ q: args.query });
            if (args.maxResults) params.set('maxResults', String(args.maxResults));
            return await this.gmailFetch('GET', `/messages?${params.toString()}`, accessToken);
          } catch (error) {
            this.logger.error(`gmail_search failed: ${error}`);
            throw new Error(`Failed to search Gmail: ${(error as Error).message}`);
          }
        },
      },
      {
        name: 'gmail_list_labels',
        readOnly: true,
        description:
          'List all Gmail labels for the authenticated user. Returns system labels (INBOX, SENT, DRAFT, etc.) and user-created labels with their IDs, names, and message/thread counts.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {},
        },
        execute: async () => {
          if (!accessToken) throw new Error('Gmail access token is required');
          try {
            return await this.gmailFetch('GET', '/labels', accessToken);
          } catch (error) {
            this.logger.error(`gmail_list_labels failed: ${error}`);
            throw new Error(`Failed to list Gmail labels: ${(error as Error).message}`);
          }
        },
      },
    ];
  }

  async testConnection(accessToken: string, _config?: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
    try {
      this.logger.info('Testing Gmail connection via /gmail/v1/users/me/profile');
      const url = 'https://gmail.googleapis.com/gmail/v1/users/me/profile';
      const res = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!res.ok) {
        const errorBody = await res.text();
        return { ok: false, error: `Gmail API error ${res.status}: ${errorBody}` };
      }

      return { ok: true };
    } catch (error) {
      const message = (error as Error).message;
      this.logger.error(`Gmail connection test failed: ${message}`);
      return { ok: false, error: message };
    }
  }
}
