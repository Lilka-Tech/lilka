import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { METADATA_ROOT } from './config.mjs';

const keyPath = process.argv[2] ?? process.env.LILKA_MARKETPLACE_ED25519_PRIVATE_KEY_FILE;
const privatePem = keyPath ? await readFile(keyPath, 'utf8') : process.env.LILKA_MARKETPLACE_ED25519_PRIVATE_KEY;
if (!privatePem) throw new Error('Pass the new private key file path or LILKA_MARKETPLACE_ED25519_PRIVATE_KEY');
const key = createPrivateKey(privatePem);
const publicJwk = createPublicKey(key).export({ format: 'jwk' });
const rootPath = join(process.cwd(), METADATA_ROOT, 'root.json');
let previousVersion = 0;
try {
  previousVersion = Number(JSON.parse(await readFile(rootPath, 'utf8')).signed?.version ?? 0);
} catch {}
const version = Math.max(previousVersion + 1, 1);
const signed = {
  schemaVersion: 1,
  version,
  expiresAt: new Date(Date.now() + 366 * 86_400_000).toISOString(),
  keys: { 'root-1': publicJwk },
  threshold: 1,
};
const envelope = {
  signed,
  signatures: [{ keyid: 'root-1', algorithm: 'EdDSA', signature: sign(null, Buffer.from(JSON.stringify(signed)), key).toString('base64url') }],
};
await writeFile(rootPath, `${JSON.stringify(envelope, null, 2)}\n`);
console.log(JSON.stringify({ rootVersion: version, publicJwk }, null, 2));
