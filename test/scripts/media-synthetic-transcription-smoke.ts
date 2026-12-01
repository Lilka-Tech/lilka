/** Local speech synthesis -> product HTTP upload -> ffmpeg/Whisper, no microphone. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { TranscriptionService } from '../../src/server/lilka/tools/application/services/transcription.service';
import { FileValidationService } from '../../src/server/shared/modules/filesystem/file-validation.service';

const temporary = await mkdtemp(join(tmpdir(), 'lilka-synthetic-speech-'));
process.env.LILKA_DATA_DIR = join(temporary, 'data');
const server = Fastify();
let clean = false;
async function cleanup() {
  if (clean) return;
  clean = true;
  await server.close();
  await rm(temporary, { recursive: true, force: true });
}
process.on('SIGTERM', () => void cleanup().then(() => process.exit(0)));
try {
  // Public model cache is read in place. Never copy user settings/provider credentials.
  await access(join(homedir(), '.cache/whisper/tiny.pt'));
  execFileSync('/usr/bin/say', [
    '-v',
    'Samantha',
    '-o',
    join(temporary, 'speech.aiff'),
    'The blue notebook is on the wooden table. This is a synthetic audio test.',
  ]);
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    join(temporary, 'speech.aiff'),
    '-ar',
    '16000',
    '-ac',
    '1',
    join(temporary, 'speech.mp3'),
  ]);
  const logger = { debug() {}, error() {}, warn() {}, info() {} };
  const transcription = new TranscriptionService(new FileValidationService(logger as never), {
    execute: async () => ({ transcriptionWhisperModel: 'tiny', transcriptionLanguage: 'en' }),
  } as never);
  const { AudioPromptController } = await import('../../src/server/lilka/tools/inbound/controllers/audio-prompt.controller');
  const controller = new AudioPromptController({ httpAdapter: { getInstance: () => server } } as never, transcription);
  await controller.onModuleInit();
  let preview = '';
  server.get('/', async (_request, reply) =>
    reply
      .type('text/html')
      .send(
        `<title>Synthetic speech QA</title><h1>Local synthetic audio only</h1><audio controls src="${preview}"></audio><button onclick="document.querySelector('audio').play()">Play synthetic audio</button>`,
      ),
  );
  const origin = await server.listen({ host: '127.0.0.1', port: 0 });
  const bytes = await readFile(join(temporary, 'speech.mp3'));
  const response = await fetch(`${origin}/api/audio-prompts?transcribe=true`, { method: 'POST', headers: { 'content-type': 'audio/mpeg' }, body: bytes });
  const payload = (await response.json()) as Record<string, unknown>;
  assert.equal(response.status, 201, JSON.stringify(payload));
  assert.equal(payload.model, 'tiny');
  assert.match(String(payload.transcript), /blue notebook/i);
  assert.match(String(payload.transcript), /wooden table/i);
  preview = String(payload.previewUrl);
  const playback = Buffer.from(await (await fetch(`${origin}${preview}`)).arrayBuffer());
  assert.deepEqual(playback, bytes);
  const proof = {
    status: 'PASS',
    origin,
    syntheticSpeechOnly: true,
    microphone: false,
    model: 'tiny',
    modelCacheReadOnly: true,
    transcript: payload.transcript,
    durationSeconds: payload.durationSeconds,
    size: bytes.length,
    exactPlaybackBytes: true,
  };
  await writeFile('docs/sdd/evidence/desktop-real-ux-audit-20261017/media-synthetic-transcription-proof.json', JSON.stringify(proof, null, 2));
  console.log(JSON.stringify(proof));
  if (process.env.LILKA_QA_KEEP_MEDIA_SERVER !== '1') await cleanup();
} catch (error) {
  await cleanup();
  throw error;
}
