import { createServer } from 'node:http';
import { listenNamedFixture } from '../network/listen.mjs';

/** Synthetic loopback documents only. No filesystem, credentials or upstream network. */
export async function createGuestLifecycleFixture() {
  const requests = [],
    sockets = new Set(),
    downloads = new Set();
  let closed = false,
    activeResponses = 0;
  const server = createServer((request, response) => {
    activeResponses++;
    response.once('close', () => activeResponses--);
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (requests.length < 256) requests.push({ method: request.method, path: url.pathname });
    if (url.pathname === '/download') {
      response.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-disposition': 'attachment; filename="synthetic-guest-download.bin"',
        'content-length': '65536',
      });
      response.write(Buffer.alloc(1024, 65));
      downloads.add(response);
      response.once('close', () => downloads.delete(response));
      return;
    }
    if (url.pathname === '/tone.wav') {
      const rate = 8000,
        samples = 2000,
        wav = Buffer.alloc(44 + samples * 2);
      wav.write('RIFF');
      wav.writeUInt32LE(wav.length - 8, 4);
      wav.write('WAVEfmt ', 8);
      wav.writeUInt32LE(16, 16);
      wav.writeUInt16LE(1, 20);
      wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(rate, 24);
      wav.writeUInt32LE(rate * 2, 28);
      wav.writeUInt16LE(2, 32);
      wav.writeUInt16LE(16, 34);
      wav.write('data', 36);
      wav.writeUInt32LE(samples * 2, 40);
      for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(1200 * Math.sin((i * 2 * Math.PI * 440) / rate)), 44 + i * 2);
      response.writeHead(200, { 'content-type': 'audio/wav' });
      response.end(wav);
      return;
    }
    const name = /^\/[A-F]$/.test(url.pathname) ? url.pathname.slice(1) : 'fixture';
    response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src 'self'",
    });
    response.end(
      `<!doctype html><title>HARNESS_GUEST_${name}</title><h1>HARNESS_GUEST_${name}</h1><label>Synthetic draft<input id="draft" autocomplete="off"></label><a id="download" href="/download">Synthetic download</a><audio id="tone" src="/tone.wav" loop></audio><button id="play" onclick="document.querySelector('#tone').play()">Play synthetic tone</button>`,
    );
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  await listenNamedFixture(server);
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    snapshot: () => ({ requests: [...requests], activeResponses, sockets: sockets.size, downloads: downloads.size, closed }),
    releaseDownloads() {
      for (const response of downloads) response.end(Buffer.alloc(65536 - 1024, 66));
    },
    async close() {
      if (closed) return;
      closed = true;
      for (const response of downloads) response.destroy();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
