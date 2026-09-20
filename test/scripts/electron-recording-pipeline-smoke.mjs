/**
 * Validates the Lilka recording pipeline shape: pending source IPC + compose + MediaRecorder.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const workDir = mkdtempSync(join(tmpdir(), 'lilka-pipeline-smoke-'));
const outputWebm = join(workDir, 'capture.webm');
const metaPath = join(workDir, 'meta.json');
const mainPath = join(workDir, 'main.cjs');
const preloadPath = join(workDir, 'preload.cjs');
const rendererPath = join(workDir, 'renderer.html');

writeFileSync(
  rendererPath,
  `<!doctype html><body><script>
    async function composeRecordingStream(displayStreams, audioInputs) {
      const output = new MediaStream();
      const videoTrack = displayStreams[0].getVideoTracks()[0];
      output.addTrack(videoTrack);
      const displayAudioTracks = displayStreams.flatMap((stream) => stream.getAudioTracks());
      if (audioInputs.length === 0) {
        for (const track of displayAudioTracks) output.addTrack(track);
        return output;
      }
      const audioContext = new AudioContext();
      const destination = audioContext.createMediaStreamDestination();
      for (const track of displayAudioTracks) {
        audioContext.createMediaStreamSource(new MediaStream([track])).connect(destination);
      }
      for (const input of audioInputs) {
        const micStream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: input.deviceId } } });
        audioContext.createMediaStreamSource(micStream).connect(destination);
      }
      const mixedTrack = destination.stream.getAudioTracks()[0];
      if (mixedTrack) output.addTrack(mixedTrack);
      return output;
    }

    async function run() {
      const sourceId = await window.electronAPI.getPendingSourceId();
      await window.electronAPI.setPendingSource(sourceId);
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const composed = await composeRecordingStream([displayStream], []);
      const audioTracks = composed.getAudioTracks();
      if (audioTracks.length === 0) throw new Error('Composed stream has no audio tracks');

      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus') ? 'video/webm;codecs=vp8,opus' : 'video/webm';
      const recorder = new MediaRecorder(composed, { mimeType: mime });
      const chunks = [];
      recorder.ondataavailable = (event) => { if (event.data.size > 0) chunks.push(event.data); };
      recorder.start(1000);
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await new Promise((resolve) => { recorder.onstop = resolve; recorder.stop(); });
      composed.getTracks().forEach((track) => track.stop());

      const blob = new Blob(chunks, { type: mime });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
      await window.electronAPI.finish({
        audioTrackCount: audioTracks.length,
        webmBase64: btoa(binary),
      });
    }

    run().catch((error) => window.electronAPI.finish({ error: String(error) }));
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
let pendingDesktopCaptureSourceId = null;

if (process.platform === 'darwin') {
  app.commandLine.appendSwitch('disable-features', 'MacCatapLoopbackAudioForScreenShare');
}

app.whenReady().then(async () => {
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
    const selected = pendingDesktopCaptureSourceId
      ? sources.find((source) => source.id === pendingDesktopCaptureSourceId)
      : sources[0];
    pendingDesktopCaptureSourceId = null;
    callback({ video: selected, audio: request.audioRequested ? 'loopback' : undefined });
  }, { useSystemPicker: false });

  const win = new BrowserWindow({ show: false, webPreferences: { preload: ${JSON.stringify(preloadPath)}, contextIsolation: true } });
  ipcMain.handle('get-pending-source-id', async () => {
    const sources = await desktopCapturer.getSources({ types: ['window'] });
    return sources[0]?.id ?? null;
  });
  ipcMain.handle('set-pending-source', async (_event, sourceId) => {
    pendingDesktopCaptureSourceId = sourceId;
  });
  ipcMain.handle('finish', (_event, payload) => {
    fs.writeFileSync(metaPath, JSON.stringify(payload, null, 2));
    if (payload.webmBase64) fs.writeFileSync(outputWebm, Buffer.from(payload.webmBase64, 'base64'));
    app.quit();
  });
  await win.loadFile(rendererPath);
});
`,
);

writeFileSync(
  preloadPath,
  `const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('electronAPI', {
  getPendingSourceId: () => ipcRenderer.invoke('get-pending-source-id'),
  setPendingSource: (sourceId) => ipcRenderer.invoke('set-pending-source', sourceId),
  finish: (payload) => ipcRenderer.invoke('finish', payload),
});`,
);

spawnSync(electronPath, [mainPath], { timeout: 120000 });
const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
const ffprobe = spawnSync('ffprobe', ['-hide_banner', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', outputWebm], { encoding: 'utf8' });
const streams = ffprobe.stdout.trim().split('\n').filter(Boolean);
const hasAudio = streams.includes('audio');
console.log(
  JSON.stringify(
    {
      meta: { audioTrackCount: meta.audioTrackCount, error: meta.error },
      streams,
      hasAudio,
    },
    null,
    2,
  ),
);
rmSync(workDir, { recursive: true, force: true });
process.exit(meta.error || !hasAudio ? 1 : 0);
