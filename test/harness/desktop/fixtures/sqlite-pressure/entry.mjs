// Owned fixture subprocess, not loaded by the application. Holds an empty write
// transaction on its private SQLite file; never touches domain/journal rows.
import { Database } from 'bun:sqlite';
import { createInterface } from 'node:readline';

const [databasePath, nonce] = process.argv.slice(2);
if (!databasePath?.startsWith('/') || !/^[a-f0-9]{48}$/.test(nonce) || !process.env.LILKA_HARNESS_RUN_ID) throw Error('SQLITE_LOCK_PRIVATE_H01_REQUIRED');
const db = new Database(databasePath);
let held = false,
  closed = false;
const emit = (stage) => process.stdout.write(JSON.stringify({ nonce, stage, pid: process.pid }) + '\n');
function close() {
  if (closed) return;
  closed = true;
  try {
    if (held) db.exec('ROLLBACK');
  } finally {
    db.close();
    emit('closed');
    process.exitCode = 0;
  }
}
const watchdog = setTimeout(() => {
  close();
  process.exit(124);
}, 15000);
process.on('SIGTERM', () => {
  clearTimeout(watchdog);
  close();
  process.exit(0);
});
const lines = createInterface({ input: process.stdin });
lines.on('line', (line) => {
  let value;
  try {
    value = JSON.parse(line);
  } catch {
    return;
  }
  if (value.nonce !== nonce) return;
  if (value.command === 'acquire' && !held) {
    db.exec('BEGIN IMMEDIATE');
    held = true;
    emit('held');
  }
  if (value.command === 'release') {
    clearTimeout(watchdog);
    close();
    lines.close();
  }
});
lines.on('close', () => {
  clearTimeout(watchdog);
  close();
});
emit('ready');
