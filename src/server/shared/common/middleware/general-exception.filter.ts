import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { ZodError } from 'zod';
import { PinoLogger } from 'nestjs-pino';

interface ErrorResponseBody {
  statusCode: number;
  message: string;
  errorCode: string;
  issues?: unknown;
}

@Catch()
export class GeneralExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext(GeneralExceptionFilter.name);
  }

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();

    const { status, message, errorCode, issues } = this.resolveError(exception);

    const includeStack = process.env.NODE_ENV !== 'production';
    this.logger.error(
      `[${status}] ${errorCode}: ${message}`,
      includeStack && exception instanceof Error ? exception.stack : undefined,
    );

    if (!reply.sent) {
      const body: ErrorResponseBody = { statusCode: status, message, errorCode };
      if (issues !== undefined) body.issues = issues;
      reply.status(status).send(body);
    }
  }

  private resolveError(exception: unknown): {
    status: number;
    message: string;
    errorCode: string;
    issues?: unknown;
  } {
    if (exception instanceof ZodError) {
      return {
        status: 400,
        message: 'Validation failed',
        errorCode: 'VALIDATION_ERROR',
        issues: exception.issues,
      };
    }

    if (exception instanceof HttpException) {
      return {
        status: exception.getStatus(),
        message: exception.message,
        errorCode: 'HTTP_EXCEPTION',
      };
    }

    if (exception instanceof Error) {
      if (exception.message.includes('UNIQUE')) {
        return {
          status: 409,
          message: exception.message,
          errorCode: 'UNIQUE_CONSTRAINT_VIOLATION',
        };
      }
      return { status: 500, message: exception.message, errorCode: 'INTERNAL_ERROR' };
    }

    return { status: 500, message: String(exception), errorCode: 'INTERNAL_ERROR' };
  }
}
