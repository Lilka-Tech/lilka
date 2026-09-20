import { createTestRuntimeEnvironment } from '../../scripts/lib/test-runtime-environment.mjs';

/** Called only by dedicated E2E server processes, before loading the Nest application. */
export function isolateServerRuntime() {
  const runtime = createTestRuntimeEnvironment();
  Object.assign(process.env, runtime.env);
  process.once('exit', () => runtime.cleanup());
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(0));
  return runtime;
}
