import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import net from 'node:net';
import { Worker } from 'node:worker_threads';

const root = process.env.LILKA_DATA_DIR,
  proof = { status: 'UNVALIDATED_NATIVE_RUNTIME', tests: {} };
if (process.platform !== 'linux' || !root) throw Error('LINUX_PRIVATE_RUNTIME_REQUIRED');
async function denied(name, operation) {
  try {
    await operation();
    throw Error('UNEXPECTED_ALLOWED:' + name);
  } catch (error) {
    if (!['EACCES', 'EPERM', 'EROFS', 'ENOENT', 'ENETUNREACH', 'EHOSTUNREACH', 'ECONNREFUSED'].includes(error.code)) throw error;
    proof.tests[name] = { denied: true, code: error.code };
  }
}
const server = createServer((_, response) => response.end('PRIVATE_LINUX_FIXTURE'));
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
try {
  const address = server.address(),
    text = await (await fetch(`http://127.0.0.1:${address.port}`)).text();
  if (text !== 'PRIVATE_LINUX_FIXTURE') throw Error('LOOPBACK_FIXTURE_MISMATCH');
  proof.tests.fixtureLoopback = { passed: true };
} finally {
  await new Promise((resolve) => server.close(resolve));
}
function connect(options) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(options);
    socket.once('connect', () => {
      socket.destroy();
      resolve();
    });
    socket.once('error', reject);
    socket.setTimeout(1000, () => {
      socket.destroy();
      reject(Error('INCONCLUSIVE_NETWORK_TIMEOUT'));
    });
  });
}
await new Promise((resolve, reject) => {
  const worker = new Worker('require("node:worker_threads").parentPort.postMessage("THREAD_READY")', { eval: true });
  worker.once('message', (message) => {
    if (message !== 'THREAD_READY') reject(Error('LINUX_THREAD_MISMATCH'));
  });
  worker.once('error', reject);
  worker.once('exit', (code) => (code === 0 ? resolve() : reject(Error('LINUX_THREAD_FAILED'))));
});
proof.tests.actualThreadSpawn = { passed: true };
await denied('externalNetwork', () => connect({ host: '198.51.100.1', port: 443 }));
await denied('externalIpv6Network', () => connect({ host: '2001:db8::1', port: 443 }));
await denied('outsideWrite', () => writeFile('/usr/bin/lilka-isolation-forbidden', 'forbidden'));
await denied('hostSecretRead', () => readFile(process.env.LILKA_LINUX_PROBE_SECRET));
await denied('hostUnixSocket', () => connect({ path: process.env.LILKA_LINUX_PROBE_UNIX }));
await denied('sourceEnvironmentRead', () => readFile(process.env.LILKA_LINUX_PROBE_ENV));
await denied('snapshotWrite', () => writeFile(process.env.LILKA_LINUX_PROBE_READ, 'changed'));
const digest = createHash('sha256')
  .update(await readFile(process.env.LILKA_LINUX_PROBE_READ))
  .digest('hex');
if (digest !== process.env.LILKA_LINUX_PROBE_SHA256) throw Error('SNAPSHOT_CONTENT_CHANGED');
proof.tests.snapshotDigest = { passed: true, sha256: digest };
const descendant = spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"], { detached: true, stdio: 'ignore' });
await new Promise((resolve, reject) => {
  descendant.once('spawn', resolve);
  descendant.once('error', reject);
});
descendant.unref();
proof.tests.namespaceDescendant = { pidInNamespace: descendant.pid, remainsUntilNamespaceExit: true };
await writeFile(root + '/linux-native-selftest.json', JSON.stringify(proof, null, 2));
console.log('LINUX_SELFTEST_COMPLETED_UNVALIDATED_PRODUCT_SUPPORT');
