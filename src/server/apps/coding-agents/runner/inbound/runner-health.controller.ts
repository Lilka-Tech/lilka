import { Controller, Get, Header } from '@nestjs/common';
import { RunnerLoopService } from '../domain/runner-loop.service';

@Controller()
export class RunnerHealthController {
  constructor(private readonly loop: RunnerLoopService) {}

  @Get('health')
  health() {
    return { status: 'ok', service: 'lilka-runner' };
  }

  @Get('ready')
  ready() {
    return { status: this.loop.isReady() ? 'ready' : 'stopping', processing: this.loop.isProcessing() };
  }

  @Get('metrics')
  @Header('content-type', 'text/plain; version=0.0.4; charset=utf-8')
  metrics() {
    return [
      '# HELP lilka_runner_ready Whether the runner can claim work.',
      '# TYPE lilka_runner_ready gauge',
      `lilka_runner_ready ${this.loop.isReady() ? 1 : 0}`,
      '# HELP lilka_runner_processing Whether the runner is processing a job.',
      '# TYPE lilka_runner_processing gauge',
      `lilka_runner_processing ${this.loop.isProcessing() ? 1 : 0}`,
      '',
    ].join('\n');
  }
}
