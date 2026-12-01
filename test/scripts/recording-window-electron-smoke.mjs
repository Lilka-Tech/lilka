#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const temporary = await mkdtemp(join(tmpdir(), 'lilka-record-window-'));
const title = `Lilka synthetic recording QA ${randomUUID()}`;
let app;
try {
  const entry = join(temporary, 'entry.ts'),
    bundle = join(temporary, 'capture.js');
  await writeFile(
    entry,
    `import {captureDisplayStream,pickRecordingMimeType,stopMediaRecorder} from '${root}/src/client/lilka/features/projects/lib/recordingCapture';globalThis.qaCapture={captureDisplayStream,pickRecordingMimeType,stopMediaRecorder};`,
  );
  execFileSync('bun', ['build', '--target=browser', '--format=iife', `--outfile=${bundle}`, entry], { cwd: root, stdio: 'pipe' });
  const preload = join(temporary, 'preload.cjs');
  await writeFile(
    preload,
    `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('electronAPI',{isElectron:true,setPendingDesktopCaptureSource:id=>ipcRenderer.invoke('pending',id)});`,
  );
  const main = join(temporary, 'main.cjs');
  await writeFile(
    main,
    `const {app,BrowserWindow,ipcMain,systemPreferences,desktopCapturer,session}=require('electron');app.setPath('userData',${JSON.stringify(join(temporary, 'profile'))});globalThis.qa={status:null,sourceId:null,cancel:false,pending:null};ipcMain.handle('pending',(_event,id)=>{qa.pending=id;return true;});app.whenReady().then(async()=>{qa.status=process.platform==='darwin'?systemPreferences.getMediaAccessStatus('screen'):'unavailable';const win=new BrowserWindow({show:qa.status==='granted',width:480,height:320,title:${JSON.stringify(title)},webPreferences:{contextIsolation:true,preload:${JSON.stringify(preload)}}});qa.sourceId=win.getMediaSourceId();session.defaultSession.setDisplayMediaRequestHandler(async(_request,callback)=>{if(qa.status!=='granted'||qa.cancel||qa.pending!==qa.sourceId){qa.pending=null;callback({});return;}const sources=await desktopCapturer.getSources({types:['window'],thumbnailSize:{width:0,height:0},fetchWindowIcons:false});const own=sources.find(source=>source.id===qa.sourceId&&source.name===${JSON.stringify(title)});qa.pending=null;if(!own){callback({});return;}callback({video:own});},{useSystemPicker:false});await win.loadFile(${JSON.stringify(join(temporary, 'synthetic.html'))});});`,
  );
  await writeFile(
    join(temporary, 'synthetic.html'),
    `<title>${title}</title><h1>Synthetic QA window only</h1><canvas width="400" height="160"></canvas><script>const c=document.querySelector('canvas').getContext('2d');let n=0;setInterval(()=>{c.fillStyle=n++%2?'#ec4899':'#2563eb';c.fillRect(0,0,400,160);c.fillStyle='#fff';c.font='24px sans-serif';c.fillText('QA synthetic '+n,20,80)},100)</script>`,
  );
  app = await electron.launch({ args: [main], env: { ...process.env, ELECTRON_RUN_AS_NODE: '' } });
  const page = await app.firstWindow();
  page.on('pageerror', (error) => process.stderr.write(`renderer: ${error.message}\n`));
  const state = await app.evaluate(() => globalThis.qa);
  if (state.status !== 'granted') {
    console.log(
      JSON.stringify(
        {
          status: 'SKIP',
          permission: state.status,
          reason: 'Screen recording is not granted for this isolated Electron runtime. No permission request or source enumeration was performed.',
        },
        null,
        2,
      ),
    );
  } else {
    assert.match(state.sourceId, /^window:/);
    await page.addScriptTag({ path: bundle });
    const result = await page.evaluate(async (sourceId) => {
      const source = { id: sourceId, name: document.title, thumbnail: '', appIcon: null, isScreen: false };
      const stream = await qaCapture.captureDisplayStream(true, source, 'exclude');
      if (stream.getAudioTracks().length) throw new Error('Unexpected audio capture');
      const recorder = new MediaRecorder(stream, { mimeType: qaCapture.pickRecordingMimeType(true) }),
        chunks = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.start(200);
      await new Promise((done) => setTimeout(done, 1400));
      const blob = await qaCapture.stopMediaRecorder(recorder, chunks);
      stream.getTracks().forEach((track) => {
        track.stop();
      });
      const video = document.createElement('video');
      video.muted = true;
      video.src = URL.createObjectURL(blob);
      document.body.append(video);
      await new Promise((done, reject) => {
        video.onloadedmetadata = done;
        video.onerror = () => reject(new Error('Invalid recorded video'));
      });
      await video.play();
      await new Promise((done) => setTimeout(done, 150));
      video.pause();
      const metadata = {
        width: video.videoWidth,
        height: video.videoHeight,
        duration: Number.isFinite(video.duration) ? video.duration : 'streaming',
        currentTime: video.currentTime,
        mime: blob.type,
        size: blob.size,
        audioTracks: stream.getAudioTracks().length,
      };
      const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
      URL.revokeObjectURL(video.src);
      return { metadata, bytes };
    }, state.sourceId);
    assert.ok(result.metadata.size > 1024);
    assert.ok(result.metadata.width > 0);
    assert.ok(result.metadata.height > 0);
    assert.ok(result.metadata.currentTime > 0);
    assert.equal(result.metadata.audioTracks, 0);
    await writeFile(join(temporary, 'synthetic-window.webm'), Buffer.from(result.bytes));
    assert.equal(Buffer.from(result.bytes).subarray(0, 4).toString('hex'), '1a45dfa3');
    await app.evaluate(() => {
      globalThis.qa.cancel = true;
    });
    const canceled = await page.evaluate(async (sourceId) => {
      try {
        const stream = await qaCapture.captureDisplayStream(
          true,
          { id: sourceId, name: document.title, thumbnail: '', appIcon: null, isScreen: false },
          'exclude',
        );
        stream.getTracks().forEach((t) => {
          t.stop();
        });
        return false;
      } catch {
        return true;
      }
    }, state.sourceId);
    assert.equal(canceled, true);
    assert.equal((await readdir(temporary)).filter((name) => name.endsWith('.webm')).length, 1);
    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          permission: state.status,
          source: 'own synthetic BrowserWindow by exact window ID and UUID title',
          metadata: result.metadata,
          validWebm: true,
          playback: true,
          cancelRejected: true,
          cancelCreatedFile: false,
          profileAndVideoRemovedInFinally: true,
        },
        null,
        2,
      ),
    );
  }
} finally {
  await app?.close();
  await rm(temporary, { recursive: true, force: true });
}
