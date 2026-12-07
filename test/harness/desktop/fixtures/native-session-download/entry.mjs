import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, session, WebContentsView } from 'electron';
import { closeGuestAndWait } from './close-guest.mjs';

// Electron development entry keeps Chromium switches in process.argv.
const ownEntry = process.argv.findIndex((value) => value.endsWith('/native-session-download/entry.mjs'));
const [directory, origin, nonce] = ownEntry >= 0 ? process.argv.slice(ownEntry + 1) : [];
const emit = (value) => process.stdout.write(JSON.stringify({ nonce, ...value }) + '\n');
let host, guest, timer;
async function main() {
  try {
    emit({ kind: 'phase', phase: 'boot' });
    if (!/^[a-f0-9]{48}$/.test(nonce) || !path.isAbsolute(directory) || new URL(origin).hostname !== '127.0.0.1') throw Error('NATIVE_DOWNLOAD_SCOPE_INVALID');
    app.setPath('userData', path.join(directory, 'electron-data'));
    await app.whenReady();
    emit({ kind: 'phase', phase: 'ready' });
    const { attachGuestLifecycle, readGuestProtection } = await import(new URL('./product-lifecycle.mjs', `file://${directory}/`).href);
    host = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
    const foreign = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
    const partition = `persist:fixture-${nonce}`,
      ownedSession = session.fromPartition(partition);
    guest = new WebContentsView({ webPreferences: { session: ownedSession, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    host.contentView.addChildView(guest);
    attachGuestLifecycle(guest.webContents, host.webContents);
    if (readGuestProtection(foreign.webContents, guest.webContents.id) !== null) throw Error('NATIVE_DOWNLOAD_FOREIGN_OWNER_VISIBLE');
    foreign.destroy();
    timer = setTimeout(() => {
      emit({ stage: 'failed', message: 'NATIVE_DOWNLOAD_DEADLINE' });
      app.exit(1);
    }, 20000);
    for (const mode of ['complete', 'cancel']) {
      await guest.webContents.loadURL(`${origin}/A`);
      const target = path.join(directory, `${mode}.bin`);
      const done = new Promise((resolve, reject) =>
        ownedSession.once('will-download', (_event, item, owner) => {
          try {
            if (owner !== guest.webContents) throw Error('NATIVE_DOWNLOAD_WRONG_OWNER');
            item.setSavePath(target);
            const protection = readGuestProtection(host.webContents, owner.id);
            if (protection?.downloads !== 1) throw Error('NATIVE_DOWNLOAD_NOT_PROTECTED');
            emit({ stage: 'held', mode, downloads: protection.downloads, guestId: owner.id });
            item.once('done', async (_event, state) => {
              try {
                const after = readGuestProtection(host.webContents, owner.id);
                if (after?.downloads !== 0) throw Error('NATIVE_DOWNLOAD_PROTECTION_RETAINED');
                if (mode === 'complete') {
                  if (state !== 'completed') throw Error(`NATIVE_DOWNLOAD_NOT_COMPLETED:${state}`);
                  const data = await readFile(target);
                  emit({
                    stage: 'result',
                    mode,
                    state,
                    downloads: after.downloads,
                    bytes: data.length,
                    sha256: createHash('sha256').update(data).digest('hex'),
                  });
                } else {
                  if (state !== 'cancelled') throw Error(`NATIVE_DOWNLOAD_NOT_CANCELLED:${state}`);
                  emit({ stage: 'result', mode, state, downloads: after.downloads });
                }
                resolve();
              } catch (error) {
                reject(error);
              }
            });
            if (mode === 'cancel') item.cancel();
          } catch (error) {
            reject(error);
          }
        }),
      );
      await guest.webContents.executeJavaScript("document.querySelector('#download').click()", true);
      await done;
    }
    const id = guest.webContents.id;
    await closeGuestAndWait(guest.webContents);
    if (readGuestProtection(host.webContents, id) !== null) throw Error('NATIVE_DOWNLOAD_REGISTRY_RETAINED');
    emit({ stage: 'passed', registryReleased: true });
    clearTimeout(timer);
    host.destroy();
    app.quit();
  } catch (error) {
    emit({
      stage: 'failed',
      message: String(error.message).slice(0, 1024),
      argumentShape: {
        count: process.argv.length,
        entryIndex: ownEntry,
        directoryType: typeof directory,
        originType: typeof origin,
        nonceLength: typeof nonce === 'string' ? nonce.length : null,
      },
    });
    clearTimeout(timer);
    guest?.webContents?.close();
    host?.destroy();
    app.exit(1);
  }
}
// Do not await at module scope: Electron must finish evaluating ESM before ready.
void main();
