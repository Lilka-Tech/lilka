import { createHash } from 'node:crypto';
import Ajv from 'ajv';
export function selectSessionMcp(servers, name) {
  const matches = (servers ?? []).filter((server) => server.name === name);
  if (matches.length !== 1) throw Error('ACP_FIXTURE_MCP_SERVER_REQUIRED');
  const server = matches[0];
  if (
    server.type !== 'stdio' ||
    !server.command?.startsWith('/') ||
    !Array.isArray(server.args) ||
    server.args.length > 8 ||
    !Array.isArray(server.env) ||
    server.env.length > 64
  )
    throw Error('ACP_FIXTURE_MCP_CONFIG_INVALID');
  const env = {};
  for (const item of server.env) {
    if (!/^[A-Z][A-Z0-9_]+$/.test(item.name) || typeof item.value !== 'string' || Buffer.byteLength(item.value) > 8192)
      throw Error('ACP_FIXTURE_MCP_ENV_INVALID');
    env[item.name] = item.value;
  }
  const url = new URL(env.LILKA_WORKSPACE_URL ?? env.LILKA_ORCHESTRATION_URL ?? 'invalid:');
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port) throw Error('ACP_FIXTURE_MCP_LOOPBACK_REQUIRED');
  return { command: server.command, args: server.args, env };
}
export function assertMcpExpected(result, expected) {
  if (result?.isError) throw Error('ACP_FIXTURE_MCP_RETURNED_ERROR');
  const items = result?.content;
  if (!Array.isArray(items) || items.some((item) => item.type !== 'text' || typeof item.text !== 'string')) throw Error('ACP_FIXTURE_MCP_RESULT_SHAPE');
  const text = items.map((item) => item.text).join('');
  if (Buffer.byteLength(text) > 1024 * 1024) throw Error('ACP_FIXTURE_MCP_RESULT_CAPACITY');
  const body = JSON.parse(text);
  for (const [key, value] of Object.entries(expected ?? {}))
    if (JSON.stringify(body[key]) !== JSON.stringify(value)) throw Error(`ACP_FIXTURE_MCP_RESULT_MISMATCH:${key}`);
  return { body, bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex') };
}
/** Assert only against the selected actual MCP catalog, never fixture-supplied schemas. */
export function assertMcpSchema(tool, step) {
  const check = step.schemaAssertion;
  if (!check) return null;
  if (step.name !== 'spawn_subagent_team' || !tool?.inputSchema || Buffer.byteLength(JSON.stringify(tool.inputSchema)) > 65536)
    throw Error('ACP_FIXTURE_MCP_SCHEMA_CONTRACT');
  const schema = tool.inputSchema,
    leader = schema.properties?.leaderTargetAgentId?.enum,
    workers = schema.properties?.tasks?.items?.properties?.targetAgentId?.enum;
  if (
    !Array.isArray(leader) ||
    !Array.isArray(workers) ||
    leader.length > 128 ||
    workers.length > 128 ||
    [...leader, ...workers].some((id) => typeof id !== 'string' || id.length > 128)
  )
    throw Error('ACP_FIXTURE_MCP_TARGET_ENUM_REQUIRED');
  for (const id of check.includedTargetIds) if (!leader.includes(id) || !workers.includes(id)) throw Error('ACP_FIXTURE_MCP_INCLUDED_TARGET_MISSING');
  for (const id of check.excludedTargetIds) if (leader.includes(id) || workers.includes(id)) throw Error('ACP_FIXTURE_MCP_EXCLUDED_TARGET_EXPOSED');
  const validate = new Ajv({ strict: false, validateFormats: false, allErrors: true }).compile(schema);
  if (!validate(check.validArguments)) throw Error('ACP_FIXTURE_MCP_POSITIVE_CONTROL_INVALID');
  const argsValid = validate(step.args);
  if (argsValid !== check.expectedValid) throw Error('ACP_FIXTURE_MCP_ARGUMENT_VALIDITY_MISMATCH');
  if (
    !argsValid &&
    (!validate.errors?.length ||
      validate.errors.some((error) => error.keyword !== 'enum' || !/^\/(?:leaderTargetAgentId|tasks\/\d+\/targetAgentId)$/.test(error.instancePath)))
  )
    throw Error('ACP_FIXTURE_MCP_NEGATIVE_NOT_TARGET_ENUM');
  return {
    type: 'mcp-schema-validated',
    representation: 'actual-mcp-list-tools',
    name: step.name,
    includedTargets: check.includedTargetIds.length,
    excludedTargets: check.excludedTargetIds.length,
    positiveControlValid: true,
    argsValid,
    schemaSha256: createHash('sha256').update(JSON.stringify(schema)).digest('hex'),
  };
}
/** Executes only the exact session-provided MCP configuration using the actual
 * MCP client. Provider fixture metadata is never substituted for a tool call. */
export async function executeSessionMcp({ servers, step, signal, notify }) {
  const config = selectSessionMcp(servers, step.serverName),
    [{ Client }, { StdioClientTransport }] = await Promise.all([
      import('@modelcontextprotocol/sdk/client/index.js'),
      import('@modelcontextprotocol/sdk/client/stdio.js'),
    ]);
  const client = new Client({ name: 'lilka-synthetic-acp-mcp-client', version: '1.0.0' }),
    transport = new StdioClientTransport({ ...config, env: { ...process.env, ...config.env }, stderr: 'pipe' });
  let stderrBytes = 0,
    closed,
    hadChild = false;
  const trackClose = () => {
    if (closed) return;
    hadChild = transport.pid !== null;
    if (!hadChild) return;
    const previous = transport.onclose;
    closed = new Promise((resolve) => {
      transport.onclose = () => {
        previous?.();
        resolve();
      };
    });
  };
  try {
    await client.connect(transport, { signal, timeout: 10000 });
    trackClose();
    transport.stderr?.on('data', (chunk) => {
      stderrBytes += chunk.length;
    });
    const catalog = await client.listTools({}, { signal, timeout: 10000 });
    const selected = catalog.tools.filter((tool) => tool.name === step.name);
    if (selected.length !== 1) throw Error('ACP_FIXTURE_MCP_TOOL_NOT_EXPOSED');
    const schemaProof = assertMcpSchema(selected[0], step);
    if (schemaProof) notify(schemaProof);
    let response;
    try {
      response = await client.callTool({ name: step.name, arguments: step.args }, undefined, { signal, timeout: 60000 });
    } catch (error) {
      if (
        !step.expectedError ||
        error.code !== step.expectedError.code ||
        String(error.message).replace(/^MCP error -?\d+: /, '') !== step.expectedError.message
      )
        throw error;
      notify({ type: 'mcp-call-error', name: step.name, serverName: step.serverName, code: error.code, matched: true });
      return;
    }
    if (step.expectedError) throw Error('ACP_FIXTURE_MCP_EXPECTED_REJECTION');
    const proof = assertMcpExpected(response, step.expectedJson);
    notify({ type: 'mcp-call-result', name: step.name, serverName: step.serverName, bytes: proof.bytes, sha256: proof.sha256, matched: true });
  } finally {
    trackClose();
    await client.close();
    await transport.close();
    if (hadChild && closed) {
      let timer;
      try {
        await Promise.race([
          closed,
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error('ACP_FIXTURE_MCP_EXIT_NOT_OBSERVED')), 5000);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    }
    notify({ type: 'mcp-call-closed', serverName: step.serverName, stderrBytes, actualExitObserved: true });
  }
}
