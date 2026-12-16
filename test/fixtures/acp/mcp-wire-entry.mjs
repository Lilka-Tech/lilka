import { createInterface } from 'node:readline';
import Ajv from 'ajv';
import { acpNativeDelegationSchemas } from '../../../src/server/shared/types/acp-native-delegation.ts';

const nativeSchema = acpNativeDelegationSchemas(['leader-id', 'worker-id']).team;

// Synthetic stdio MCP server used only by the fixture protocol contract test.
if (process.env.NODE_ENV !== 'test' && !process.env.LILKA_DATA_DIR && !process.env.LILKA_HARNESS_RUN_ID) {
  throw Error('PRIVATE_TEST_ENVIRONMENT_REQUIRED');
}
const timer = setTimeout(() => process.exit(124), 10000);
let calls = 0;
for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line);
  if (request.id === undefined) continue;
  let result;
  if (request.method === 'initialize')
    result = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fixture-wire', version: '1' } };
  else if (request.method === 'tools/list')
    result = {
      tools: [
        { name: 'fixture-call', description: 'Strict fixture', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
        { name: 'spawn_subagent_team', description: 'Strict native catalog', inputSchema: nativeSchema },
      ],
    };
  else if (request.method === 'tools/call' && request.params.name === 'spawn_subagent_team') {
    if (++calls !== 1) throw Error('DUPLICATE_MCP_CALL');
    if (!new Ajv({ strict: false, validateFormats: false }).validate(nativeSchema, request.params.arguments)) {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code: -32000, message: 'Invalid tool arguments' } }) + '\n');
      continue;
    }
    result = { content: [{ type: 'text', text: JSON.stringify({ success: true, calls }) }] };
  } else if (request.method === 'tools/call') {
    if (request.params.name !== 'fixture-call' || !['owned-id', 'expected-error'].includes(request.params.arguments.id) || ++calls !== 1)
      throw Error('STRICT_MCP_CALL_MISMATCH');
    if (request.params.arguments.id === 'expected-error') {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code: -32000, message: 'ACP_DELEGATION_TARGET_INVALID' } }) + '\n');
      continue;
    }
    result = { content: [{ type: 'text', text: JSON.stringify({ success: true, id: 'owned-id', calls }) }] };
  } else throw Error('UNEXPECTED_MCP_METHOD');
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) + '\n');
}
clearTimeout(timer);
