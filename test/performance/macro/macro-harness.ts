// Macrobenchmark app harness for the Lilka performance suite.
//
// Bootstraps an in-memory NestApp equivalent to the e2e suite (TypeORM sqlite
// :memory:, Fastify adapter, real modules) and exposes helpers to measure:
//   * cold bootstrap latency (module compile + app.init + listen)
//   * HTTP round-trip latency/throughput against real routes
//   * use-case-level throughput against the domain + persistence layer
//
// This is a *macro* benchmark: it exercises the wired stack end-to-end but stays
// fully local and deterministic (no external providers, no LLM calls).
//
// It boots via the harness-local `createMacroApp` (no entities glob) to sidestep
// the brace-expansion/minimatch resolution bug that currently breaks the shared
// `createE2EApp` under Bun — see macro/macro-app.ts for the full rationale. The
// module *list* still comes from the shared e2e setup so we exercise the same
// wiring.

import { e2eModules } from '../../e2e/lilka/setup';
import { CpuMeter, memorySnapshot, nowMs } from '../lib/resource-sampler.mjs';
import { round } from '../lib/stats.mjs';
import { createMacroApp } from './macro-app';

export type MacroApp = {
  app: any;
  baseUrl: string;
  moduleRef: any;
  bootstrapMs: number;
  bootstrapMemoryMiB: { rssDelta: number; heapUsedDelta: number };
};

/**
 * Boot the in-memory Nest application and measure how long the bootstrap costs.
 * Pass the module list you want wired (defaults to a representative slice).
 */
export async function bootMacroApp(modules: any[] = defaultModules()): Promise<MacroApp> {
  const memBefore = memorySnapshot();
  const cpu = new CpuMeter().start();
  const startedAt = nowMs();

  const { app, baseUrl, moduleRef } = await createMacroApp(modules);

  const bootstrapMs = nowMs() - startedAt;
  cpu.read();
  const memAfter = memorySnapshot();

  return {
    app,
    baseUrl,
    moduleRef,
    bootstrapMs: round(bootstrapMs),
    bootstrapMemoryMiB: {
      rssDelta: round(memAfter.rssMiB - memBefore.rssMiB),
      heapUsedDelta: round(memAfter.heapUsedMiB - memBefore.heapUsedMiB),
    },
  };
}

/** A representative-but-cheap module slice for HTTP + use-case macrobenchmarks. */
export function defaultModules(): any[] {
  return [e2eModules.providers, e2eModules.models, e2eModules['user-settings']];
}

/** Close the app; safe to call more than once. */
export async function shutdownMacroApp(macro: MacroApp | null): Promise<void> {
  if (!macro?.app) return;
  try {
    await macro.app.close();
  } catch {
    // best-effort teardown
  }
}
