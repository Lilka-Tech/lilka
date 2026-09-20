import { Injectable, type OnApplicationBootstrap, Optional } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { type Subscription, take } from 'rxjs';
import { LilkaBootstrapOrchestrator } from './lilka-bootstrap.orchestrator';

/** Starts canonical seeding only after the HTTP server is accepting connections. */
@Injectable()
export class LilkaDeferredBootstrapLauncher implements OnApplicationBootstrap {
  private listenSubscription?: Subscription;

  constructor(
    private readonly orchestrator: LilkaBootstrapOrchestrator,
    @Optional() private readonly adapterHost?: HttpAdapterHost,
  ) {}

  onApplicationBootstrap(): void {
    if (this.listenSubscription) return;
    if (!this.adapterHost) {
      void this.orchestrator.runDeferredBootstrap();
      return;
    }
    if (this.adapterHost.listening) {
      void this.orchestrator.runDeferredBootstrap();
      return;
    }
    this.listenSubscription = this.adapterHost.listen$.pipe(take(1)).subscribe(() => {
      void this.orchestrator.runDeferredBootstrap();
    });
  }
}
