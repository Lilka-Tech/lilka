/**
 * Validates Electron desktop loopback audio is muxed into recorded WebM output.
 * Run: bun test/scripts/electron-audio-capture-smoke.mjs
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const workDir = mkdtempSync(join(tmpdir(), 'lilka-audio-smoke-'));
const outputWebm = join(workDir, 'capture.webm');
const metaPath = join(workDir, 'capture.json');
const mainPath = join(workDir, 'main.cjs');
const preloadPath = join(workDir, 'preload.cjs');
const rendererPath = join(workDir, 'renderer.html');

writeFileSync(
  rendererPath,
  `<!doctype html><body><script>
    async function run() {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const audioTrack = stream.getAudioTracks()[0] ?? null;
      if (!audioTrack || audioTrack.readyState !== 'live') {
        throw new Error('Desktop loopback audio track is missing or not live.');
      }

      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
        ? 'video/webm;codecs=vp8,opus'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      const chunks = [];
      recorder.ondataavailable = (event) => { if (event.data.size > 0) chunks.push(event.data); };
      recorder.start(250);
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await new Promise((resolve) => { recorder.onstop = resolve; recorder.stop(); });
      stream.getTracks().forEach((track) => track.stop());

      const blob = new Blob(chunks, { type: mime });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
      await window.electronAPI.finish({
        audio: { label: audioTrack.label, readyState: audioTrack.readyState },
        bytes: bytes.length,
        mime,
        webmBase64: btoa(binary),
      });
    }

    run().catch((error) => window.electronAPI.finish({ error: String(error), stack: error?.stack ?? null }));
  </script></body>`,
);

writeFileSync(
  mainPath,
  `
const { app, BrowserWindow, desktopCapturer, ipcMain, session } = require('electron');
const fs = require('node:fs');

const outputWebm = ${JSON.stringify(outputWebm)};
const metaPath = ${JSON.stringify(metaPath)};
const rendererPath = ${JSON.stringify(rendererPath)};

if (process.platform === 'darwin') {
  app.commandLine.appendSwitch('disable-features', 'MacCatapLoopbackAudioForScreenShare');
}

app.whenReady().then(async () => {
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    const sources = await desktopCapturer.getSources({ types: ['screen'] });
    callback({
      video: sources[0],
      audio: request.audioRequested ? 'loopback' : undefined,
    });
  }, { useSystemPicker: false });

  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: ${JSON.stringify(preloadPath)},
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  ipcMain.handle('finish', (_event, payload) => {
    fs.writeFileSync(metaPath, JSON.stringify(payload, null, 2));
    if (payload.webmBase64) {
      fs.writeFileSync(outputWebm, Buffer.from(payload.webmBase64, 'base64'));
    }
    app.quit();
  });

  await win.loadFile(rendererPath);
});
`,
);

writeFileSync(
  preloadPath,
  `
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('electronAPI', {
  finish: (payload) => ipcRenderer.invoke('finish', payload),
});
`,
);

const result = spawnSync(electronPath, [mainPath], {
  encoding: 'utf8',
  timeout: 120_000,
});

let meta = {};
try {
  const raw = JSON.parse(readFileSync(metaPath, 'utf8'));
  meta = {
    audio: raw.audio,
    bytes: raw.bytes,
    mime: raw.mime,
    error: raw.error,
  };
} catch {
  meta = {
    parseError: true,
    stderr: result.stderr,
    stdout: result.stdout?.slice(0, 500),
  };
}

const ffprobe = spawnSync('ffprobe', ['-hide_banner', '-show_entries', 'stream=codec_type,codec_name', '-of', 'csv=p=0', outputWebm], { encoding: 'utf8' });

const streams = ffprobe.stdout
  .trim()
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean);
const hasAudio = streams.some((line) => line.endsWith(',audio'));

console.log(
  JSON.stringify(
    {
      meta,
      streams,
      hasAudio,
      exitCode: result.status,
      stderrTail: result.stderr?.slice(-800) ?? '',
    },
    null,
    2,
  ),
);

rmSync(workDir, { recursive: true, force: true });
process.exit(meta.error || !hasAudio ? 1 : 0);
