import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { FastifyReply } from 'fastify';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();

    const status = exception instanceof HttpException ? exception.getStatus() : 500;

    const message =
      exception instanceof Error ? exception.message : String(exception);

    const stack = exception instanceof Error ? exception.stack : undefined;

    this.logger.error(`[${status}] ${message}`, stack);

    if (!reply.sent) {
      reply.status(status).send({
        statusCode: status,
        message,
      });
    }
  }
}
