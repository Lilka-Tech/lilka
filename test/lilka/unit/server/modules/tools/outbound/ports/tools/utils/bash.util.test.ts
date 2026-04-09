import { describe, expect, it } from 'bun:test';
import {
  runBash,
  runBashWithArgs,
} from '@/server/modules/lilka/tools/outbound/ports/tools/utils/bash.util';

describe('bash.util', () => {
  it('executes command strings by splitting executable and args', async () => {
    const output = await runBash('node -e "process.stdout.write(\'ok\')"');

    expect(output).toBe('ok');
  });

  it('executes command with explicit args', async () => {
    const output = await runBashWithArgs('node', ['-e', "process.stdout.write('ok-args')"]);

    expect(output).toBe('ok-args');
  });
});
