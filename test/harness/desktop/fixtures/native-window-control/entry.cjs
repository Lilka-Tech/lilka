const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'),
  path = require('node:path');
const data = fs.realpathSync(process.env.LILKA_DATA_DIR),
  html = fs.realpathSync(process.env.LILKA_WINDOW_PROBE_HTML);
if (path.dirname(html) !== data) throw Error('OWNED_HTML_REQUIRED');
app.setPath('userData', data);
app.setPath('temp', process.env.MAC_CHROMIUM_TMPDIR);
const watchdog = setTimeout(() => app.exit(2), 30000);
watchdog.unref();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 320, height: 240, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true } });
  await win.loadFile(html);
  process.stdout.write(JSON.stringify({ ready: true, pid: process.pid, windowId: win.id }) + '\n');
});
process.on('SIGTERM', () => app.quit());
