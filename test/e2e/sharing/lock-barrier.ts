import { withPortableRootLock } from '../../../src/server/lilka/harness/portable/portable-root-lock';

// Hold the real kernel lock until the host acknowledges both API mutations.
// This controls scheduling only; all resource writes still use the real APIs.
await withPortableRootLock('/workspace/.agents', async () => {
  console.log('SHARING_LOCK_READY');
  await new Response(Bun.stdin.stream()).text();
});
