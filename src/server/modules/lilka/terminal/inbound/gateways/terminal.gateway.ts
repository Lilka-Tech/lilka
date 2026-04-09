import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { TerminalService } from '../../domain/services/terminal.service';

// NOTE: No authentication on WebSocket upgrade. Acceptable for single-user local deployment.
// For multi-user: validate auth token from request headers before accepting connection.
export function registerTerminalWebSocket(
  fastify: FastifyInstance,
  terminalService: TerminalService,
) {
  fastify.get(
    '/terminal/ws/:sessionId',
    { websocket: true },
    (socket, req: FastifyRequest<{ Params: { sessionId: string } }>) => {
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
    },
  );
}
