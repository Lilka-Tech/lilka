import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { createSoakAcpScript, verifySoakAcpCycle } from './soak-acp.mjs';
import { launchAcpFixture } from '../fixtures/acp/launch.mjs';

test('ACP soak allocates unique exact prompts for all 60 cycles and requires ownership', async () => {
  const prompts = Array.from({ length: 60 }, (_, index) => createSoakAcpScript(index + 1).turns)
    .flat()
    .map((turn) => turn.prompt);
  expect(new Set(prompts).size).toBe(120);
  for (const value of [0, 61, 1.5, NaN]) expect(() => createSoakAcpScript(value)).toThrow('SC32_ACP_CYCLE_INVALID');
  await expect(verifySoakAcpCycle({}, { cycle: 1 })).rejects.toThrow('SC32_ACP_OWNERSHIP_REQUIRED');
});

test('ACP soak script traverses real stdio with strict current-message admission and exact answers', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID) throw Error('PRIVATE_HARNESS_REQUIRED');
  const directory = await mkdtemp(path.join(tmpdir(), 'soak-acp-contract-'));
  const { turns, scenario } = createSoakAcpScript(60);
  const fixture = await launchAcpFixture({ directory, scenario, ownershipMode: 'external-supervisor' });
  const responses: any[] = [];
  const lines = createInterface({ input: fixture.child.stdout });
  lines.on('line', (line) => responses.push(JSON.parse(line)));
  const rpc = async (id: number, method: string, params = {}) => {
    fixture.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    const deadline = Date.now() + 3000;
    while (!responses.some((message) => message.id === id) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 5));
    const response = responses.find((message) => message.id === id);
    if (!response) throw Error('SC32_ACP_STDIO_TIMEOUT');
    return response;
  };
  try {
    const sessionId = (await rpc(1, 'session/new')).result.sessionId;
    for (const [index, turn] of turns.entries()) {
      const envelope = `<system>\nfixture\n</system>\n\n<messages>\n${JSON.stringify([{ role: 'user', content: turn.prompt }])}\n</messages>`;
      expect((await rpc(index + 2, 'session/prompt', { sessionId, prompt: [{ type: 'text', text: envelope }] })).result.stopReason).toBe('end_turn');
    }
    expect(responses.filter((message) => message.method === 'session/update').map((message) => message.params.update.content.text)).toEqual(
      turns.map((turn) => turn.expected),
    );
    expect(fixture.acceptedSequence.map((entry) => entry.turnIndex)).toEqual([0, 1]);
    expect(fixture.oracleErrors).toHaveLength(0);
    fixture.assertScriptComplete();
    await rpc(4, 'session/close', { sessionId });
  } finally {
    await fixture.stop();
    lines.close();
    await rm(directory, { recursive: true, force: true });
  }
});
