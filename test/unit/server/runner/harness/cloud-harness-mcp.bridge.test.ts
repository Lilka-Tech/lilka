import { afterEach, beforeAll, describe, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EgressPolicyService } from '@/server/apps/coding-agents/cloud/domain/services/egress-policy.service';
import { CloudHarnessMcpBridge } from '@/server/apps/coding-agents/runner/harness/domain/services/cloud-harness-mcp.bridge';
import { CloudHarnessMcpRegistry } from '@/server/apps/coding-agents/runner/harness/domain/services/cloud-harness-mcp.registry';
import { CloudHarnessMcpToolAdapterRegistry } from '@/server/apps/coding-agents/runner/harness/domain/services/cloud-harness-tool.registry';
import { cloudHarnessMcpToolName } from '@/server/apps/coding-agents/runner/harness/domain/types/cloud-harness-mcp.types';
import { packHarnessDirectory } from '@/server/shared/cloud/cloud-lilka-bundle';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';

const stdioOptions: Array<{ command: string; args?: string[]; env?: Record<string, string> }> = [];
const toolCalls: Array<{ name: string; arguments: Record<string, unknown> }> = [];
let clientCloseCount = 0;
const ORIGINAL_ALLOWLIST = process.env.LILKA_MCP_STDIO_ALLOWLIST;

mock.module('@modelcontextprotocol/sdk/client/stdio.js', () => ({
  StdioClientTransport: class {
    constructor(options: { command: string; args?: string[]; env?: Record<string, string> }) {
      stdioOptions.push(options);
    }
  },
}));

mock.module('@modelcontextprotocol/sdk/client/streamableHttp.js', () => ({
  StreamableHTTPClientTransport: class {},
}));

mock.module('@modelcontextprotocol/sdk/client/index.js', () => ({
  Client: class {
    async connect() {}
    async listTools() {
      return {
        tools: [{ name: 'ping', description: 'Ping the fixture server', inputSchema: { type: 'object', properties: {} } }],
      };
    }
    async callTool(request: { name: string; arguments: Record<string, unknown> }) {
      toolCalls.push(request);
      return { isError: false, content: [{ type: 'text', text: 'pong' }] };
    }
    async close() {
      clientCloseCount++;
    }
  },
}));

const cleanup: string[] = [];
afterEach(async () => {
  stdioOptions.length = 0;
  toolCalls.length = 0;
  clientCloseCount = 0;
  if (ORIGINAL_ALLOWLIST === undefined) delete process.env.LILKA_MCP_STDIO_ALLOWLIST;
  else process.env.LILKA_MCP_STDIO_ALLOWLIST = ORIGINAL_ALLOWLIST;
  for (const directory of cleanup.splice(0)) await rm(directory, { recursive: true, force: true });
});

async function fixtureBundle() {
  const root = await mkdtemp(join(tmpdir(), 'lilka-cloud-mcp-bundle-'));
  cleanup.push(root);
  await mkdir(join(root, 'resources/mcps'), { recursive: true });
  await mkdir(join(root, 'resources/agents'), { recursive: true });
  await writeFile(
    join(root, 'manifest.yaml'),
    `schemaVersion: 2
project:
  id: qa
  name: QA
resources:
  mcp:
    - id: fixture
      path: resources/mcps/fixture.yaml
  agent:
    - id: triage
      path: resources/agents/triage.yaml
`,
  );
  await writeFile(
    join(root, 'resources/mcps/fixture.yaml'),
    `ref: mcp:fixture
name: Fixture MCP
transport: stdio
command: node
args: ["fixture-mcp.js"]
envBindings:
  API_TOKEN: MCP_API_KEY
tools:
  - name: ping
    description: Ping the fixture server
`,
  );
  await writeFile(
    join(root, 'resources/agents/triage.yaml'),
    `ref: agent:triage
name: Triage
description: triage agent
systemPrompt: Analyze the alert carefully
mcpRefs:
  - mcp:fixture
`,
  );
  const archive = await packHarnessDirectory(root);
  const workspaceRef = await mkdtemp(join(tmpdir(), 'lilka-cloud-mcp-workspace-'));
  cleanup.push(workspaceRef);
  const bundleArchive = join(workspaceRef, 'bundle.tar.gz');
  const bundleRoot = join(workspaceRef, 'root');
  await mkdir(bundleRoot, { recursive: true });
  await writeFile(bundleArchive, archive);
  const tar = await import('tar');
  await tar.x({ cwd: bundleRoot, gzip: true, file: bundleArchive });
  return workspaceRef;
}

describe('cloud harness MCP bridge', () => {
  let registry: CloudHarnessMcpRegistry;
  let bridge: CloudHarnessMcpBridge;
  let toolRegistry: CloudHarnessMcpToolAdapterRegistry;

  beforeAll(() => {
    registry = new CloudHarnessMcpRegistry();
    bridge = new CloudHarnessMcpBridge(new EgressPolicyService());
    toolRegistry = new CloudHarnessMcpToolAdapterRegistry();
  });

  it('parses MCP resources and agent mcpRefs from a materialized harness workspace', async () => {
    const workspaceRef = await fixtureBundle();
    const snapshot = await registry.loadFromWorkspace(workspaceRef);
    expect([...snapshot.mcps.keys()]).toEqual(['mcp:fixture']);
    expect(snapshot.mcps.get('mcp:fixture')).toMatchObject({
      name: 'Fixture MCP',
      command: 'node',
      envBindings: { API_TOKEN: 'MCP_API_KEY' },
    });
    expect(snapshot.agentMcpRefs.get('agent:triage')).toEqual(['mcp:fixture']);
  });

  it('spawns stdio MCP servers per session and filters tools by agent permissions', async () => {
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';
    const workspaceRef = await fixtureBundle();
    const snapshot = await registry.loadFromWorkspace(workspaceRef);
    const session = await bridge.openSession({
      registry: snapshot,
      secrets: { MCP_API_KEY: 'secret-token' },
      allowedHosts: [],
    });

    expect(stdioOptions).toHaveLength(1);
    expect(stdioOptions[0]?.command).toBe('node');
    expect(stdioOptions[0]?.args).toEqual(['fixture-mcp.js']);
    expect(stdioOptions[0]?.env?.API_TOKEN).toBe('secret-token');

    const permittedTools = session.listTools(snapshot.agentMcpRefs.get('agent:triage'));
    expect(permittedTools.map((tool) => tool.name)).toEqual(['ping']);
    expect(session.listTools(['mcp:missing'])).toEqual([]);

    const agentTools = toolRegistry.buildForAgent(session, snapshot, 'agent:triage');
    const toolName = cloudHarnessMcpToolName('mcp:fixture', 'ping');
    expect(agentTools.has(toolName)).toBe(true);
    await expect(agentTools.get(toolName)?.call(toolName, {})).resolves.toEqual([{ type: 'text', text: 'pong' }]);
    expect(toolCalls).toEqual([{ name: 'ping', arguments: {} }]);

    const restrictedTools = toolRegistry.buildForAgent(session, snapshot, 'agent:other');
    expect(restrictedTools.size).toBe(0);
    expect(restrictedTools.has('execute_mcp')).toBe(false);

    await session.close();
    expect(clientCloseCount).toBe(1);
  });

  it('rejects stdio commands outside the cloud allowlist', async () => {
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';
    const snapshot = {
      mcps: new Map([
        [
          'mcp:unsafe',
          {
            ref: 'mcp:unsafe',
            name: 'Unsafe',
            transport: McpTransport.STDIO,
            command: 'curl',
            args: [],
            envBindings: {},
            tools: [],
          },
        ],
      ]),
      agentMcpRefs: new Map(),
    };
    await expect(
      bridge.openSession({
        registry: snapshot,
        secrets: {},
        allowedHosts: [],
      }),
    ).rejects.toThrow('not allowlisted');
  });
});
