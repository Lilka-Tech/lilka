import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executeMeetingsCommand } from '@/cli/commands/meetings';
import type { CliIo } from '@/cli/types';

function makeBufferedIo(): { io: CliIo; stdout: () => string; stderr: () => string } {
  let out = '';
  let err = '';
  return {
    io: {
      stdoutWrite: (chunk) => {
        out += chunk;
      },
      stderrWrite: (chunk) => {
        err += chunk;
      },
      stdin: process.stdin,
      env: process.env,
    },
    stdout: () => out,
    stderr: () => err,
  };
}

describe('lilka meetings CLI command', () => {
  let tempRoot = '';
  let prevAgentsHome: string | undefined;
  const meetingId = '1798119034038-15165';

  beforeAll(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'lilka-meetings-cli-'));
    prevAgentsHome = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_AGENTS_HOME = join(tempRoot, '.agents');

    const bundle = join(tempRoot, '.agents', 'meetings', `${meetingId}.lilka-meeting`);
    await mkdir(bundle, { recursive: true });
    await writeFile(
      join(bundle, 'meeting.json'),
      JSON.stringify({
        recordingId: meetingId,
        title: 'Problemas com deploy e PR',
        durationMs: 180_000,
        createdAt: '2026-12-24T10:00:00.000Z',
      }),
    );
    await writeFile(join(bundle, 'notes.md'), '# Notas — Problemas com deploy e PR\n\n## Resumo\nCard cancelado após erro de deploy.\n');
    await writeFile(
      join(bundle, 'transcript.md'),
      [
        '# Problemas com deploy e PR',
        '',
        '## Transcrição',
        '',
        '**Você** · 00:15',
        'Começamos falando de small talk.',
        '',
        '**Outros** · 01:30',
        'O deploy falhou e precisamos cancelar o card.',
        '',
        '**Você** · 02:45',
        'Combinado, encerrando a call.',
      ].join('\n'),
    );
  });

  afterAll(async () => {
    if (prevAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
    else process.env.LILKA_AGENTS_HOME = prevAgentsHome;
    if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
  });

  it('lists, shows full markdown, filters --from/--to range, and searches topics', () => {
    const listBuf = makeBufferedIo();
    expect(executeMeetingsCommand(['list'], listBuf.io, tempRoot)).toBe(0);
    expect(listBuf.stdout()).toContain(meetingId);
    expect(listBuf.stdout()).toContain('Problemas com deploy e PR');

    const showBuf = makeBufferedIo();
    expect(executeMeetingsCommand(['show', meetingId, '--md'], showBuf.io, tempRoot)).toBe(0);
    expect(showBuf.stdout()).toContain('Card cancelado após erro de deploy.');
    expect(showBuf.stdout()).toContain('O deploy falhou e precisamos cancelar o card.');

    const rangeBuf = makeBufferedIo();
    expect(executeMeetingsCommand(['show', meetingId, '--from', '01:00', '--to', '02:00', '--md'], rangeBuf.io, tempRoot)).toBe(0);
    expect(rangeBuf.stdout()).toContain('O deploy falhou');
    expect(rangeBuf.stdout()).not.toContain('small talk');
    expect(rangeBuf.stdout()).not.toContain('encerrando a call');

    const searchBuf = makeBufferedIo();
    expect(executeMeetingsCommand(['search', '--meeting', meetingId, 'deploy'], searchBuf.io, tempRoot)).toBe(0);
    expect(searchBuf.stdout()).toContain(`[${meetingId} @ 01:30]`);
  });
});
