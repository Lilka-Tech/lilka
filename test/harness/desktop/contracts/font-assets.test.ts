import { expect, test } from 'bun:test';
import { mkdtemp, readFile, realpath, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHarnessEnvironment } from '../runner/environment.mjs';
import { validateFontAssets } from '../runner/font-assets.mjs';
import { parseQualitySmokeArguments } from '../runner/quality-smoke-cli.mjs';
import { createHarnessSupervisor } from '../runner/supervisor.mjs';

test('font allowlist validates magic, exact regular identity, limits and CLI before spawn', async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'font-contract-')));
  try {
    const font = path.join(root, 'fixture.ttf');
    await writeFile(font, Buffer.concat([Buffer.from('00010000', 'hex'), Buffer.alloc(12)]));
    expect((await validateFontAssets([font]))[0]).toMatchObject({ bytes: 16, scope: 'exact-font-file-read-only' });
    await symlink(font, path.join(root, 'link.ttf'));
    await expect(validateFontAssets([path.join(root, 'link.ttf')])).rejects.toThrow('REGULAR');
    await writeFile(path.join(root, 'wrong.ttf'), 'not a font header');
    await expect(validateFontAssets([path.join(root, 'wrong.ttf')])).rejects.toThrow('MAGIC');
    await expect(validateFontAssets(Array(5).fill(font))).rejects.toThrow('MAX4');
    const huge = path.join(root, 'huge.ttf');
    await writeFile(huge, Buffer.from('00010000', 'hex'));
    await truncate(huge, 32 * 1024 * 1024 + 1);
    await expect(validateFontAssets([huge])).rejects.toThrow('BYTES');
    expect(() => parseQualitySmokeArguments(['app', 'receipt', '--font-asset=relative.ttf'])).toThrow('FONT_ASSET');
    expect(
      parseQualitySmokeArguments(['app', 'receipt', '--outer-seatbelt-only', '--local-campaign=markdown-fragmented', `--font-asset=${font}`]).modes,
    ).toContain(`--font-asset=${font}`);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('actual Seatbelt literal font read does not expose sibling HOME or .env', async () => {
  if (process.platform !== 'darwin') throw Error('DARWIN_REQUIRED');
  const home = await realpath(await mkdtemp(path.join(tmpdir(), 'font-private-home-')));
  const env = await createHarnessEnvironment();
  let supervisor;
  try {
    const font = path.join(home, 'fixture.ttf'),
      sibling = path.join(home, 'personal.txt'),
      secret = path.join(home, '.env');
    await writeFile(font, Buffer.concat([Buffer.from('00010000', 'hex'), Buffer.alloc(12)]));
    await writeFile(sibling, 'synthetic');
    await writeFile(secret, 'synthetic');
    const previous = process.env.HOME;
    try {
      process.env.HOME = home;
      supervisor = await createHarnessSupervisor({ environment: env, fontAssets: [font] });
    } finally {
      process.env.HOME = previous;
    }
    const policy = await readFile(supervisor.policyPath, 'utf8');
    expect(policy).toContain(`(literal "${font}")`);
    expect(policy).not.toContain(`(subpath "${font}")`);
    const child = await supervisor.spawn(env.env.LILKA_HARNESS_NODE_PATH, [
      '-e',
      `const fs=require('fs');const result={font:fs.readFileSync(${JSON.stringify(font)}).length};for(const [key,p]of ${JSON.stringify([
        ['sibling', sibling],
        ['env', secret],
      ])}){try{fs.readFileSync(p);result[key]=false;}catch(e){result[key]=['EPERM','EACCES'].includes(e.code)}}console.log(JSON.stringify(result));`,
    ]);
    let output = '';
    child.stdout.on('data', (c) => (output += c));
    const code = await new Promise((r) => child.once('close', r));
    expect(code).toBe(0);
    expect(JSON.parse(output)).toEqual({ font: 16, sibling: true, env: true });
  } finally {
    await supervisor?.close();
    await env.cleanup();
    await rm(home, { recursive: true, force: true });
  }
});
