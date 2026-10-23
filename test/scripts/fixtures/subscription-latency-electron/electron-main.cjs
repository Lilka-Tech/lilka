const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
app.disableHardwareAcceleration();
app.setPath('userData', process.env.SUBSCRIPTION_QA_USER_DATA);
app.whenReady().then(async () => {
  app.dock?.hide();
  const window = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  try {
    await window.loadURL(process.env.SUBSCRIPTION_QA_URL);
    const result = await window.webContents.executeJavaScript('window.__subscriptionQaPromise');
    const passed = result.baselineBlocked && result.activeStreams === 12 && result.fixedMaxMs < 500;
    const proof = { passed, electron: process.versions.electron, ...result };
    fs.writeFileSync(process.env.SUBSCRIPTION_QA_OUTPUT, JSON.stringify(proof, null, 2));
    console.log(JSON.stringify(proof));
    app.exit(passed ? 0 : 1);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
setTimeout(() => app.exit(2), 20000).unref();
