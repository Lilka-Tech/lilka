import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { McpSecurityPolicyService } from '../../src/server/lilka/mcps/domain/services/mcp-security-policy.service';
import { McpConnectionAdapter } from '../../src/server/lilka/mcps/outbound/adapters/mcp-connection.adapter';
import { McpTransport } from '../../src/server/shared/enums/tools/mcp-transport.enum';
import { withoutGeneration } from '../../src/server/shared/modules/ai/generation-execution-policy';

const url = process.argv[2];
assert.match(url, /^https:\/\/127\.0\.0\.1:\d+\/mcp$/);
const adapter = new McpConnectionAdapter({ info() {}, error() {}, debug() {}, warn() {} } as never, new McpSecurityPolicyService(), {
  resolve: async () => ({}),
} as never);
const id = randomUUID();
try {
  const discovered = await adapter.connect({ id, name: 'QA HTTP Phase3', transport: McpTransport.STREAMABLE_HTTP, url } as never);
  assert.equal(discovered[0]?.sourceName, 'qa_echo');
  assert.equal(adapter.isConnected(id), true);
  assert.equal(adapter.canExecuteWithoutGeneration(id, 'qa_echo'), true);
  const result = await withoutGeneration(() => adapter.callTool(id, 'qa_echo', { text: 'ação 日本語' }));
  assert.match(JSON.stringify(result), /QA_HTTP_ECHO:ação 日本語/);
  await adapter.disconnect(id);
  assert.equal(adapter.isConnected(id), false);
  await assert.rejects(() => adapter.callTool(id, 'qa_echo', { text: 'must-not-run' }));
  const proof = {
    status: 'PASS',
    url,
    transport: 'streamable-http',
    serverResponseMode: 'SDK SSE',
    discovered: discovered.map((tool) => tool.sourceName),
    callResult: result,
    withoutGeneration: true,
    disconnectRejectedFurtherCall: true,
  };
  await writeFile('docs/sdd/evidence/desktop-real-ux-audit-20261017/mcp-http-native-proof.json', JSON.stringify(proof, null, 2));
  console.log(JSON.stringify(proof));
} finally {
  await adapter.onApplicationShutdown();
}
