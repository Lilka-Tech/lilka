import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { SystemPermissionSnapshot } from '../../../server/shared/schemas/system-permission-status';
import { listenOwnedLoopback } from '../../../shared/helpers/owned-loopback-endpoints';

export async function startSystemPermissionBridge(observe: () => SystemPermissionSnapshot) {
  const token = randomBytes(32).toString('hex');
  const server = createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/permissions') {
      res.writeHead(404).end();
      return;
    }
    if (req.headers['x-lilka-permission-token'] !== token) {
      res.writeHead(401).end();
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(observe()));
  });
  await listenOwnedLoopback(server, 'permissions');
  const port = (server.address() as { port: number }).port;
  return { host: '127.0.0.1', port, token, close: () => server.close() };
}
