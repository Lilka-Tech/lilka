import 'reflect-metadata';
import { rm } from 'node:fs/promises';
import * as path from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { LilkaBootstrapOrchestrator } from '@/server/lilka/bootstrap/lilka-bootstrap.orchestrator';
import { CliAppModule } from '@/server/lilka/cli-app.module';
import { HookLifecycleTraceWriter } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-trace.writer';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import type { CliRuntimeHandle } from './types';

export interface BootstrapCliRuntimeOptions {
  ephemeralDir?: string | null;
}

interface FlushableHookWriter {
  flushes?: Map<string, Promise<void>>;
  recoverPending?: () => Promise<void>;
}

async function flushHookTraceWriter(app: INestApplicationContext): Promise<void> {
  const writer = app.get(HookLifecycleTraceWriter, { strict: false }) as unknown as FlushableHookWriter | undefined;
  if (!writer) return;
  const inFlight = writer.flushes instanceof Map ? [...writer.flushes.values()] : [];
  if (inFlight.length > 0) {
    await Promise.allSettled(inFlight);
  }
  await writer.recoverPending?.().catch(() => undefined);
}

/**
 * Boots Lilka's headless NestJS application context (`CliAppModule`, no TCP port
 * bound) and awaits the single memoized `LilkaBootstrapOrchestrator.runDeferredBootstrap()`.
 */
export async function bootstrapCliRuntime(options: BootstrapCliRuntimeOptions = {}): Promise<CliRuntimeHandle> {
  const ephemeralDir = options.ephemeralDir ?? null;
  let app: INestApplicationContext | null = null;

  try {
    app = await NestFactory.createApplicationContext(CliAppModule, { logger: false, abortOnError: false });
    const orchestrator = app.get(LilkaBootstrapOrchestrator, { strict: false });
    await orchestrator?.runDeferredBootstrap();
  } catch (error) {
    if (app) {
      await app.close().catch(() => undefined);
    }
    if (ephemeralDir) {
      await rm(ephemeralDir, { recursive: true, force: true }).catch(() => undefined);
    }
    throw error;
  }

  const dataDir = resolveLilkaDataDirectory();
  const databasePath = process.env.LILKA_DATABASE_PATH ? path.resolve(process.env.LILKA_DATABASE_PATH) : path.join(dataDir, 'lilka.db');
  const agentsHome = resolveDotAgentsUserRoot();

  let closed = false;
  const flushHooks = async (): Promise<void> => {
    if (closed || !app) return;
    await flushHookTraceWriter(app);
  };

  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    try {
      if (app) {
        const orchestrator = app.get(LilkaBootstrapOrchestrator, { strict: false });
        await orchestrator?.whenDeferredBootstrapComplete().catch(() => undefined);
        const providersSeed = app.get(ProvidersSeed, { strict: false });
        await providersSeed?.whenModelsSynced().catch(() => undefined);
        await flushHookTraceWriter(app).catch(() => undefined);
        await app.close();
      }
    } finally {
      if (ephemeralDir) {
        await rm(ephemeralDir, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  };

  return {
    app,
    ephemeralDir,
    dataDir,
    databasePath,
    agentsHome,
    flushHooks,
    close,
  };
}
