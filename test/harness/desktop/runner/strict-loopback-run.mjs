import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { withFixtureEndpointAllocator } from '../fixtures/network/listen.mjs';
import { createHarnessEnvironment } from './environment.mjs';
import { boundedLoopbackOperation, createLoopbackPortManifest } from './loopback-port-manifest.mjs';
import { createHarnessSupervisor } from './supervisor.mjs';

export const STRICT_LOOPBACK_ROLES = Object.freeze({
  fixture: 64,
  backend: 1,
  'work-browser': 1,
  permissions: 1,
  'cursor-overlay': 1,
  cdp: 9,
  inspector: 9,
  workspace: 8,
  observability: 8,
  orchestration: 8,
  publication: 8,
  'isolation-probe': 2,
  oauth: 1,
});

/** Actual servers and protocols, with finite endpoint allocation before the inherited OS policy. */
export async function withStrictLoopbackRun(options, operation) {
  options.signal?.throwIfAborted();
  if (process.platform !== 'darwin' || options.immutableReference || options.upgradeBuild)
    throw Error('STRICT_LOOPBACK_REQUIRES_CURRENT_MAC_BUILD_WITH_ENDPOINT_ALLOCATION');
  const originalDependencies = options.dependencies ?? {};
  const environment = await (originalDependencies.createEnvironment ?? createHarnessEnvironment)();
  let allocator,
    supervisor,
    result,
    primary,
    cleanupVerified = false,
    cleanupUncertain = false,
    filesystemCleanupStarted = false;
  const boundedCleanup = (operation) =>
    boundedLoopbackOperation(operation, {
      timeoutMs: 10000,
      label: 'WRAPPER_CLEANUP',
      onTimeout: () => {
        cleanupUncertain = true;
      },
    });
  const originalCleanup = environment.cleanup.bind(environment);
  environment.cleanup = async (options) => {
    if (cleanupUncertain) throw Error('STRICT_LOOPBACK_ROOT_PRESERVED_UNCERTAIN_CLEANUP');
    if (supervisor) {
      const proof = await boundedCleanup(() => supervisor.close());
      if (proof?.status !== 'exit-confirmed' || proof.remaining !== 0) throw Error('STRICT_LOOPBACK_OWNED_EXIT_UNCONFIRMED');
    }
    await boundedCleanup(() => allocator?.close());
    cleanupVerified = true;
    filesystemCleanupStarted = true;
    return boundedCleanup(() => originalCleanup(options));
  };
  try {
    const setup = createLoopbackPortManifest({ environment, roles: STRICT_LOOPBACK_ROLES });
    setup.then(
      (value) => {
        if (cleanupUncertain) value.close().catch(() => {});
      },
      () => {},
    );
    allocator = await boundedLoopbackOperation(() => setup, {
      timeoutMs: 20000,
      label: 'WRAPPER_SETUP',
      onTimeout: () => {
        cleanupUncertain = true;
      },
    });
    const descriptor = allocator.descriptor;
    Object.assign(environment.env, {
      LILKA_LOOPBACK_ENDPOINT_MANIFEST: descriptor.path,
      LILKA_LOOPBACK_ENDPOINT_MANIFEST_SHA256: descriptor.sha256,
      LILKA_LOOPBACK_ENDPOINT_NONCE: descriptor.nonce,
    });
    // These listeners are created in the owned application, not by fixture factories.
    // Hand off only declared app pools; CDP/inspector/probes/fixtures stay reserved until used.
    for (const [role, count] of Object.entries(STRICT_LOOPBACK_ROLES)) {
      if (['fixture', 'cdp', 'inspector', 'isolation-probe'].includes(role)) continue;
      for (let index = 0; index < count; index++) await allocator.take(role);
    }
    result = await withFixtureEndpointAllocator(allocator, () =>
      operation({
        ...options,
        strictLoopback: false,
        dependencies: {
          ...originalDependencies,
          createEnvironment: async () => environment,
          loopbackAllocator: allocator,
          createSupervisor: async (args) =>
            (supervisor = await (originalDependencies.createSupervisor ?? createHarnessSupervisor)({ ...args, loopbackAllocator: allocator })),
        },
      }),
    );
    if (result?.isolation?.loopbackAllowlist?.enforced !== true) throw Error('STRICT_LOOPBACK_PROOF_MISSING');
    return result;
  } catch (error) {
    primary = error;
    throw error;
  } finally {
    const errors = [];
    let owned = supervisor ? null : { status: 'exit-confirmed', remaining: 0, prelaunch: true };
    try {
      if (supervisor) owned = await boundedCleanup(() => supervisor.close());
    } catch (error) {
      errors.push(error);
    }
    if (owned?.status === 'exit-confirmed' && owned.remaining === 0 && !cleanupUncertain) {
      try {
        await boundedCleanup(() => allocator?.close());
      } catch (error) {
        errors.push(error);
      }
      if (!errors.length && !cleanupVerified) {
        try {
          await environment.cleanup({ preserveArtifacts: true });
        } catch (error) {
          errors.push(error);
        }
      }
    } else errors.push(Error('STRICT_LOOPBACK_OWNED_EXIT_UNCONFIRMED'));
    if (errors.length) {
      try {
        await writeFile(
          path.join(environment.paths.artifacts, 'strict-loopback-cleanup-error.json'),
          JSON.stringify({
            status: 'failed',
            errors: errors.map((error) => String(error.message).slice(0, 512)),
            primary: primary ? String(primary.message).slice(0, 512) : null,
            rootPreserved: !filesystemCleanupStarted,
            filesystemCleanupStarted,
            filesystemCleanupSettlement: filesystemCleanupStarted ? 'not-proven-on-error' : 'not-started',
          }),
        );
      } catch (error) {
        errors.push(error);
      }
      throw new AggregateError(primary ? [primary, ...errors] : errors, 'STRICT_LOOPBACK_CLEANUP_UNCONFIRMED', { cause: primary });
    }
  }
}
