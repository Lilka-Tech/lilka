import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readWebMcpPreference, writeWebMcpPreference } from '@/client/lilka/electron/work-browser-webmcp-preferences';

test('WebMCP defaults off, persists opt-in separately and treats malformed preferences as disabled', () => {
  const directory = mkdtempSync(join(tmpdir(), 'lilka-webmcp-pref-'));
  const file = join(directory, 'preferences.json');
  try {
    expect(readWebMcpPreference(file)).toBe(false);
    writeWebMcpPreference(file, true);
    expect(readWebMcpPreference(file)).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ enabled: true });
    writeWebMcpPreference(file, false);
    expect(readWebMcpPreference(file)).toBe(false);
    writeFileSync(file, '{broken');
    expect(readWebMcpPreference(file)).toBe(false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
