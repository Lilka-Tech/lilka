import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

type TaskAbortRegistration = {
  controller: AbortController;
  failureReason?: string;
  timedOut?: boolean;
  timeout?: ReturnType<typeof setTimeout>;
};

@Injectable()
export class TaskAbortRegistryService {
  /** Task cancellation is explicit; agency execution no longer has a hard time budget by default. */
  static readonly DEFAULT_STEP_TIMEOUT_MS = 0;
  static readonly DEFAULT_TASK_TIMEOUT_MS = TaskAbortRegistryService.DEFAULT_STEP_TIMEOUT_MS;

  private readonly registrations = new Map<string, TaskAbortRegistration>();

  constructor(
    @InjectPinoLogger(TaskAbortRegistryService.name)
    private readonly logger: PinoLogger,
  ) {}

  register(taskId: string, timeoutMs = TaskAbortRegistryService.DEFAULT_STEP_TIMEOUT_MS): AbortController {
    this.logger.debug(`input=taskId="${taskId}", timeoutMs=${timeoutMs}`);
    this.unregister(taskId);
    const controller = new AbortController();
    const timeout = this.scheduleTimeout(taskId, controller, timeoutMs);
    this.registrations.set(taskId, { controller, timeout });
    this.logger.debug('completed');
    return controller;
  }

  refreshTimeout(taskId: string, timeoutMs = TaskAbortRegistryService.DEFAULT_STEP_TIMEOUT_MS): void {
    const registration = this.registrations.get(taskId);
    if (!registration || registration.controller.signal.aborted) return;
    this.logger.debug(`input=taskId="${taskId}", timeoutMs=${timeoutMs}`);
    if (registration.timeout) clearTimeout(registration.timeout);
    registration.timedOut = false;
    registration.timeout = this.scheduleTimeout(taskId, registration.controller, timeoutMs);
    this.logger.debug('completed');
  }

  abort(taskId: string): void {
    this.logger.debug(`input=taskId="${taskId}"`);
    const registration = this.registrations.get(taskId);
    if (!registration) {
      this.logger.info('completed controller=missing');
      return;
    }
    if (!registration.controller.signal.aborted) registration.controller.abort();
    this.logger.debug('completed');
  }

  abortWithFailure(taskId: string, failureReason: string): void {
    const registration = this.registrations.get(taskId);
    if (!registration || registration.controller.signal.aborted) return;
    registration.failureReason = failureReason;
    registration.controller.abort();
  }

  getSignal(taskId: string): AbortSignal | undefined {
    return this.registrations.get(taskId)?.controller.signal;
  }

  isTimedOut(taskId: string): boolean {
    return this.registrations.get(taskId)?.timedOut === true;
  }

  getFailureReason(taskId: string): string | undefined {
    return this.registrations.get(taskId)?.failureReason;
  }

  isActive(taskId: string): boolean {
    const registration = this.registrations.get(taskId);
    return Boolean(registration && !registration.controller.signal.aborted);
  }

  unregister(taskId: string): void {
    const registration = this.registrations.get(taskId);
    if (!registration) return;
    if (registration.timeout) clearTimeout(registration.timeout);
    this.registrations.delete(taskId);
  }

  private scheduleTimeout(taskId: string, controller: AbortController, timeoutMs: number): ReturnType<typeof setTimeout> | undefined {
    if (timeoutMs <= 0) return undefined;
    return setTimeout(() => {
      const registration = this.registrations.get(taskId);
      if (registration && !controller.signal.aborted) {
        registration.timedOut = true;
        controller.abort();
      }
    }, timeoutMs);
  }
}
