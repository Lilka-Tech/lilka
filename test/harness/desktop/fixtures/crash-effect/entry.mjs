import { open, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [origin, nonce, mode] = process.argv.slice(2);
const url = new URL(origin);
if (
  url.hostname !== '127.0.0.1' ||
  url.protocol !== 'http:' ||
  !url.port ||
  !/^[a-f0-9]{48}$/.test(nonce) ||
  !['before-effect', 'after-effect', 'complete'].includes(mode)
)
  throw Error('FIXTURE_ARGS_INVALID');
const root = path.dirname(fileURLToPath(import.meta.url));
const stage = async (name) => {
  const response = await fetch(`${origin}/${nonce}/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pid: process.pid }),
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw Error('FIXTURE_CONTROL_REJECTED');
  await response.text();
};
await stage('started');
if (mode === 'complete') await stage('ownership-ready');
if (mode === 'before-effect') await stage('before-effect');
// The exclusive claim proves duplicate dispatch even if the second process races.
const claim = await open(path.join(root, 'effect.claim'), 'wx');
await claim.writeFile('claimed');
await claim.close();
let count = 0;
try {
  count = Number(await readFile(path.join(root, 'counter.json'), 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
if (!Number.isInteger(count) || count !== 0) throw Error('FIXTURE_DUPLICATE_EFFECT');
const temporary = path.join(root, `counter.${process.pid}.tmp`);
await writeFile(temporary, JSON.stringify(count + 1), { flag: 'wx' });
await rename(temporary, path.join(root, 'counter.json'));
await stage('effect-committed');
if (mode === 'after-effect') await stage('after-effect');
console.log('CRASH_FIXTURE_EFFECT_ACK_1');
