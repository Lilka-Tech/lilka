import { createInterface } from 'node:readline';

type RpcMessage = { id?: number | string; method?: string; params?: Record<string, unknown> };
type McpContentBlock = { type: 'image'; data: string; mimeType: string } | { type: 'text'; text: string };

const DATA_URL_IMAGE_RE = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/;

function parseImageDataUrl(value: unknown): { data: string; mimeType: string } | null {
  if (typeof value !== 'string') return null;
  const match = DATA_URL_IMAGE_RE.exec(value);
  if (!match) return null;
  return { mimeType: match[1].replace('image/jpg', 'image/jpeg'), data: match[2].replace(/\s+/g, '') };
}

function serializeFallbackText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

/**
 * Self-contained fallback when a bridge returns `{ result }` without prebuilt MCP `content` blocks.
 * This script is copied verbatim into isolated sandbox directories and MUST NOT import repo-local modules.
 */
function buildFallbackMcpContent(output: unknown): McpContentBlock[] {
  const record = asRecord(output);
  const image = parseImageDataUrl(record?.dataUrl);
  if (!image || !record) return [{ type: 'text', text: serializeFallbackText(output) }];
  const { dataUrl: _omitted, ...rest } = record;
  return [
    { type: 'image', data: image.data, mimeType: image.mimeType },
    { type: 'text', text: serializeFallbackText({ ...rest, imageIndex: 0 }) },
  ];
}

async function main(): Promise<void> {
  const endpoint = process.env.LILKA_WORKSPACE_URL;
  const token = process.env.LILKA_WORKSPACE_TOKEN;
  if (!endpoint || !token) throw new Error('Lilka workspace MCP requires LILKA_WORKSPACE_URL and LILKA_WORKSPACE_TOKEN');

  const write = (message: unknown) => process.stdout.write(`${JSON.stringify(message)}\n`);
  const rpcError = (id: RpcMessage['id'], code: number, message: string) => write({ jsonrpc: '2.0', id, error: { code, message } });

  /** Fetch the tool list from the bridge. Refreshed because the contextual surface changes after each action. */

  async function fetchTools(): Promise<Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>> {
    const response = await fetch(`${endpoint}/tools`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`Bridge /tools failed: ${response.status}`);
    const data = (await response.json()) as { tools: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }> };
    return data.tools;
  }

  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    let message: RpcMessage;
    try {
      message = JSON.parse(line) as RpcMessage;
    } catch {
      continue;
    }

    if (message.method === 'initialize') {
      write({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: { tools: { listChanged: true } },
          serverInfo: { name: 'lilka-workspace', version: '1.0.0' },
        },
      });
      continue;
    }

    if (message.method === 'notifications/initialized') {
      // Client acknowledgment, no response needed
      continue;
    }

    if (message.method === 'tools/list') {
      try {
        const tools = await fetchTools();
        write({
          jsonrpc: '2.0',
          id: message.id,
          result: {
            tools: tools.map((t) => ({
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema.type ? t.inputSchema : { type: 'object', ...t.inputSchema },
            })),
          },
        });
      } catch (error) {
        rpcError(message.id, -32000, error instanceof Error ? error.message : String(error));
      }
      continue;
    }

    if (message.method === 'tools/call') {
      const name = message.params?.name;
      const args = message.params?.arguments ?? {};
      if (typeof name !== 'string' || !name.trim()) {
        rpcError(message.id, -32602, 'Tool name is required');
        continue;
      }
      try {
        const response = await fetch(`${endpoint}/execute`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ name, arguments: args }),
        });
        if (!response.ok) {
          const errorBody = await response.json().catch(() => ({ error: 'Bridge execution failed' }));
          rpcError(message.id, -32000, (errorBody as { error?: string }).error ?? `HTTP ${response.status}`);
          continue;
        }
        const data = (await response.json()) as { result: unknown; content?: McpContentBlock[] };
        write({
          jsonrpc: '2.0',
          id: message.id,
          result: { content: Array.isArray(data.content) ? data.content : buildFallbackMcpContent(data.result) },
        });
        write({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
      } catch (error) {
        rpcError(message.id, -32000, error instanceof Error ? error.message : String(error));
      }
      continue;
    }

    if (message.id !== undefined) {
      rpcError(message.id, -32601, 'Method not found');
    }
  }
}

void main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
