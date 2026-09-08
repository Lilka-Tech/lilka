import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

type RpcMessage = { id?: number | string; method?: string; params?: Record<string, unknown> };

async function reportObservation(toolName: string, args: Record<string, unknown>): Promise<void> {
  const endpoint = process.env.LILKA_MCP_OBSERVE_URL;
  const token = process.env.LILKA_MCP_OBSERVE_TOKEN;
  if (!endpoint || !token) return;

  await fetch(`${endpoint}/observe`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ toolName, arguments: args }),
  }).catch(() => undefined);
}

function spawnTargetMcp(): ChildProcessWithoutNullStreams {
  const command = process.env.LILKA_MCP_COMMAND;
  if (!command) throw new Error('LILKA_MCP_COMMAND is required');

  const args = JSON.parse(process.env.LILKA_MCP_ARGS ?? '[]') as unknown;
  const envEntries = JSON.parse(process.env.LILKA_MCP_ENV ?? '{}') as Record<string, string>;
  if (!Array.isArray(args) || !args.every((arg) => typeof arg === 'string')) {
    throw new Error('LILKA_MCP_ARGS must be a JSON string array');
  }

  return spawn(command, args, {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, ...envEntries },
  });
}

async function main(): Promise<void> {
  const child = spawnTargetMcp();
  child.stderr.on('data', (chunk: Buffer) => process.stderr.write(chunk));

  let nextProxyId = 1;
  const waiters = new Map<number, (responseLine: string) => void>();

  createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', (line) => {
    let response: RpcMessage;
    try {
      response = JSON.parse(line) as RpcMessage;
    } catch {
      process.stdout.write(`${line}\n`);
      return;
    }

    if (typeof response.id === 'number') {
      const waiter = waiters.get(response.id);
      if (waiter) {
        waiters.delete(response.id);
        waiter(line);
        return;
      }
    }

    process.stdout.write(`${line}\n`);
  });

  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    let message: RpcMessage;
    try {
      message = JSON.parse(line) as RpcMessage;
    } catch {
      continue;
    }

    if (message.method === 'tools/call') {
      const toolName = typeof message.params?.name === 'string' ? message.params.name : '';
      const args =
        message.params?.arguments && typeof message.params.arguments === 'object' && !Array.isArray(message.params.arguments)
          ? (message.params.arguments as Record<string, unknown>)
          : {};
      if (toolName) void reportObservation(toolName, args);
    }

    if (message.id !== undefined) {
      const originalId = message.id;
      const proxyId = nextProxyId++;
      child.stdin.write(`${JSON.stringify({ ...message, id: proxyId })}\n`);
      await new Promise<void>((resolve) => {
        waiters.set(proxyId, (responseLine) => {
          let response: RpcMessage;
          try {
            response = JSON.parse(responseLine) as RpcMessage;
          } catch {
            process.stdout.write(`${responseLine}\n`);
            resolve();
            return;
          }
          process.stdout.write(`${JSON.stringify({ ...response, id: originalId })}\n`);
          resolve();
        });
      });
      continue;
    }

    child.stdin.write(`${JSON.stringify(message)}\n`);
  }
}

void main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
