import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

type TaskAbortRegistration = {
  controller: AbortController;
  timedOut?: boolean;
  timeout?: ReturnType<typeof setTimeout>;
};

@Injectable()
export class TaskAbortRegistryService {
  static readonly DEFAULT_TASK_TIMEOUT_MS = 120_000;

  private readonly registrations = new Map<string, TaskAbortRegistration>();

  constructor(
    @InjectPinoLogger(TaskAbortRegistryService.name)
    private readonly logger: PinoLogger,
  ) {}

  register(taskId: string, timeoutMs = TaskAbortRegistryService.DEFAULT_TASK_TIMEOUT_MS): AbortController {
    this.logger.info(`input=taskId="${taskId}", timeoutMs=${timeoutMs}`);
    this.unregister(taskId);
    const controller = new AbortController();
    const timeout =
      timeoutMs > 0
        ? setTimeout(() => {
            const registration = this.registrations.get(taskId);
            if (registration && !controller.signal.aborted) {
              registration.timedOut = true;
              controller.abort();
            }
          }, timeoutMs)
        : undefined;
    this.registrations.set(taskId, { controller, timeout });
    this.logger.info('completed');
    return controller;
  }

  abort(taskId: string): void {
    this.logger.info(`input=taskId="${taskId}"`);
    const registration = this.registrations.get(taskId);
    if (!registration) {
      this.logger.info('completed controller=missing');
      return;
    }
    if (!registration.controller.signal.aborted) registration.controller.abort();
    this.logger.info('completed');
  }

  getSignal(taskId: string): AbortSignal | undefined {
    return this.registrations.get(taskId)?.controller.signal;
  }

  isTimedOut(taskId: string): boolean {
    return this.registrations.get(taskId)?.timedOut === true;
  }

  unregister(taskId: string): void {
    const registration = this.registrations.get(taskId);
    if (!registration) return;
    if (registration.timeout) clearTimeout(registration.timeout);
    this.registrations.delete(taskId);
  }
}
