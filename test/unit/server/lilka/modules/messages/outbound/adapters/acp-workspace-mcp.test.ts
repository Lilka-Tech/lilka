import { describe, expect, it } from 'bun:test';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

const TINY_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('acp-workspace-mcp multimodal image delivery', () => {
  it('emits standard MCP image + text content blocks when a tool returns a screenshot', async () => {
    const server = createServer((req, res) => {
      if (req.url === '/execute' && req.method === 'POST') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            result: {
              screenshotId: 'shot-mcp-1',
              mimeType: 'image/png',
              dataUrl: `data:image/png;base64,${TINY_PNG_B64}`,
              annotated: true,
            },
          }),
        );
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ tools: [] }));
    });

    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    try {
      const scriptPath = resolve(process.cwd(), 'src/server/lilka/messages/outbound/adapters/acp-workspace-mcp.ts');
      const proc = Bun.spawn(['bun', scriptPath], {
        env: {
          ...process.env,
          LILKA_WORKSPACE_URL: `http://127.0.0.1:${port}`,
          LILKA_WORKSPACE_TOKEN: 'test-token',
        },
        stdin: 'pipe',
        stdout: 'pipe',
        stderr: 'pipe',
      });

      const rpcCall = JSON.stringify({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name: 'work_browser_screenshot', arguments: { annotate: true } },
      });
      proc.stdin.write(`${rpcCall}\n`);
      proc.stdin.end();

      const stdout = await new Response(proc.stdout).text();
      await proc.exited;

      const lines = stdout
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => JSON.parse(l) as { id?: number; result?: { content?: Array<Record<string, unknown>> } });
      const reply = lines.find((m) => m.id === 7);
      expect(reply?.result?.content?.[0]).toEqual({
        type: 'image',
        data: TINY_PNG_B64,
        mimeType: 'image/png',
      });
      expect(reply?.result?.content?.[1]?.type).toBe('text');
      expect(String(reply?.result?.content?.[1]?.text)).toContain('shot-mcp-1');
      expect(String(reply?.result?.content?.[1]?.text)).not.toContain(TINY_PNG_B64);
    } finally {
      server.close();
    }
  });
});
