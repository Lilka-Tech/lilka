import { Database } from 'bun:sqlite';
import { expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

(process.platform === 'darwin' ? it : it.skip)(
  'uses the real sandboxed ACP dispatcher and publication bridge without private context or narrative authority',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-structured-acp-test-'));
    const database = join(root, 'synthetic.sqlite'),
      output = join(root, 'result.json');
    const db = new Database(database);
    db.exec('CREATE TABLE acp_provider_entity(name TEXT,command TEXT,args TEXT,envData TEXT)');
    db.query('INSERT INTO acp_provider_entity VALUES (?,?,?,?)').run('Local-Controlled', process.execPath, 'unused-owned-fixture', null);
    db.close();
    try {
      const child = Bun.spawn([process.execPath, 'test/scripts/validate-memory-production-acp.ts', 'Local-Controlled', output], {
        env: { ...process.env, LILKA_VALIDATION_SOURCE_DB: database, LILKA_VALIDATION_LOCAL_ACP_FIXTURE: '1', LILKA_VALIDATION_ISOLATION_MARKERS: '1' },
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
      expect({ exit, stdout, stderr }).toEqual({ exit: 0, stdout: '', stderr: '' });
      const report = JSON.parse(await readFile(output, 'utf8'));
      expect(report.passed).toBe(true);
      expect(report.structuredPublication).toBe('publish_memory_diagnosis');
      expect(report.diagnosis.category).toBe('procedure');
      expect(report.messagesPersisted).toBe(2);
      expect(report.denied).toEqual([]);
      expect(JSON.stringify(report.contexts)).not.toContain('forbidden-real-');
      expect(JSON.stringify(report.contexts)).toContain('lilka-publication');
      expect(JSON.stringify(report.contexts)).not.toContain('lilka-orchestration');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

(process.platform === 'darwin' ? it : it.skip)(
  'launches the trusted copied MCP helper under the actual sandbox and publishes via stdio',
  async () => {
    const { spawn } = await import('node:child_process');
    const { AcpStructuredPublicationBridge } = await import('@/server/lilka/messages/outbound/adapters/acp-structured-publication.bridge');
    const { prepareIsolatedAcpLaunch } = await import('@/server/lilka/messages/outbound/adapters/acp-isolated-launch');
    const root = await mkdtemp(join(tmpdir(), 'lilka-memory-evaluation-'));
    let published: unknown;
    const bridge = new AcpStructuredPublicationBridge({
      name: 'publish_result',
      inputSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
      publish(value) {
        published = value;
      },
      reject() {},
    });
    const config = await bridge.open({ isolatedCwd: root });
    expect(config.args[0].startsWith((await import('node:fs')).realpathSync(root) + '/')).toBe(true);
    const launch = prepareIsolatedAcpLaunch(process.execPath, config.args, {}, root);
    const child = spawn(launch.command, launch.args, {
      cwd: launch.cwd,
      env: { ...launch.env, ...Object.fromEntries(config.env.map(({ name, value }) => [name, value])) },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let buffer = '',
      stderr = '';
    child.stderr.on('data', (value) => (stderr += value.toString()));
    const replies = new Map<number, (value: any) => void>();
    child.stdout.on('data', (value) => {
      buffer += value.toString();
      while (buffer.includes('\n')) {
        const at = buffer.indexOf('\n'),
          line = buffer.slice(0, at);
        buffer = buffer.slice(at + 1);
        const response = JSON.parse(line);
        replies.get(response.id)?.(response);
      }
    });
    let nextId = 0;
    const rpc = (method: string, params: unknown) =>
      new Promise<any>((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => reject(new Error('Sandboxed MCP response deadline')), 3000);
        replies.set(id, (value) => {
          clearTimeout(timer);
          resolve(value);
        });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });
    try {
      expect(
        (await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } })).result.serverInfo.name,
      ).toBe('lilka-workspace');
      expect((await rpc('tools/list', {})).result.tools.map((tool: any) => tool.name)).toEqual(['publish_result']);
      expect((await rpc('tools/call', { name: 'publish_result', arguments: { ok: true } })).result.isError).not.toBe(true);
      expect(published).toEqual({ ok: true });
      expect(stderr).toBe('');
    } finally {
      child.kill('SIGKILL');
      await bridge.close();
      expect((await import('node:fs')).existsSync(config.args[0])).toBe(false);
      launch.cleanup();
      await rm(root, { recursive: true, force: true });
    }
  },
  10000,
);
