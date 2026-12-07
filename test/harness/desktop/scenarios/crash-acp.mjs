import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
/** Actual ACP wire tool transitions surround an actual owned child effect. */
export async function crashAcpScenario(definition, effect, privateRoot) {
  if (![3, 4, 5].includes(definition.point) || !effect?.argv) throw Error('ACP_CRASH_CASE_INVALID');
  const entry = effect.argv[1],
    sha256 = createHash('sha256')
      .update(await readFile(entry))
      .digest('hex'),
    id = `crash-shell-call-${definition.point}`;
  return {
    version: 1,
    id: `SC21-owned-acp-${definition.point}`,
    mode: 'cooperative',
    watchdogMs: 60000,
    turnSelection: 'prompt-matched',
    turns: [
      {
        expectedUserMessage: `SC21_SYNTHETIC_CRASH_${definition.point}`,
        steps: [
          { type: 'text', text: definition.prefix },
          { type: 'tool', id, title: 'owned_fixture_effect', kind: 'execute', input: { fixture: 'owned-private-effect', mode: definition.toolMode } },
          {
            type: 'effect-script',
            entry,
            privateRoot,
            sha256,
            args: effect.argv.slice(2),
            ...(definition.point === 5 ? { expectStdout: 'CRASH_FIXTURE_EFFECT_ACK_1' } : {}),
          },
          ...(definition.point === 5
            ? [
                { type: 'tool-update', id, title: 'owned_fixture_effect', kind: 'execute', status: 'completed', output: 'CRASH_FIXTURE_EFFECT_ACK_1' },
                { type: 'barrier', name: 'crash-point' },
              ]
            : []),
        ],
      },
    ],
  };
}
