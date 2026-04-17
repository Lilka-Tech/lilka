import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { TerminalService } from '../../domain/services/terminal.service';

export function registerTerminalWebSocket(fastify: FastifyInstance, terminalService: TerminalService) {
  // biome-ignore lint/suspicious/noExplicitAny: @fastify/websocket augments FastifyInstance but types aren't picked up here
  // biome-ignore lint/style/useNamingConvention: `Params` is fastify's generic slot name
  (fastify as any).get('/terminal/ws/:sessionId', { websocket: true }, (socket: any, req: FastifyRequest<{ Params: { sessionId: string } }>) => {
    const { sessionId } = req.params;

    const session = terminalService.get(sessionId);
    if (!session) {
      socket.close(4004, 'Session not found');
      return;
    }

    const onPtyData = (data: string) => {
      if (socket.readyState === 1) {
        socket.send(data);
      }
    };

    terminalService.onData(sessionId, onPtyData);

    socket.on('message', (message: Buffer | string) => {
      try {
        const text = typeof message === 'string' ? message : message.toString('utf-8');
        terminalService.write(sessionId, text);
      } catch {
        // Session may have been destroyed
      }
    });

    socket.on('close', () => {
      terminalService.offData(sessionId, onPtyData);
    });

    socket.on('error', () => {
      terminalService.offData(sessionId, onPtyData);
    });
  });
}
