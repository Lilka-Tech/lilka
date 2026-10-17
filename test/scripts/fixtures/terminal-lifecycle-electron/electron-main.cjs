const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const output = process.env.TERMINAL_QA_OUTPUT;
app.disableHardwareAcceleration();
app.setPath('userData', process.env.TERMINAL_QA_USER_DATA);
app.whenReady().then(async () => {
  app.dock?.hide();
  const window = new BrowserWindow({
    show: false,
    width: 1000,
    height: 600,
    webPreferences: { nodeIntegration: false, contextIsolation: true, backgroundThrottling: false },
  });
  const failures = [];
  window.webContents.on('render-process-gone', (_e, details) => failures.push(details));
  try {
    await window.loadURL(process.env.TERMINAL_QA_URL);
    const result = await window.webContents.executeJavaScript('window.__terminalQaPromise');
    const proof = { ...result, hiddenWindow: !window.isVisible(), failures, electron: process.versions.electron };
    fs.writeFileSync(output, JSON.stringify(proof, null, 2));
    const passed =
      result.cycles === 30 &&
      result.realXtermMounts === 30 &&
      result.lateExits === 0 &&
      result.errors.length === 0 &&
      result.remainingXtermNodes === 0 &&
      result.metrics.subscribed === 30 &&
      result.metrics.unsubscribed === 30 &&
      failures.length === 0;
    console.log(JSON.stringify({ passed, ...proof }));
    app.exit(passed ? 0 : 1);
  } catch (error) {
    fs.writeFileSync(output, JSON.stringify({ error: String(error), failures }, null, 2));
    console.error(error);
    app.exit(1);
  }
});
setTimeout(() => {
  console.error('Hidden Electron terminal QA timeout');
  app.exit(2);
}, 45000).unref();
