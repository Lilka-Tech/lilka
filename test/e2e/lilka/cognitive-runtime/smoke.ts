// Offline smoke: real engine/SDK/stdio implementations with synthetic providers.
const child = Bun.spawn(
  [
    process.execPath,
    'test',
    'test/integration/server/lilka/messages/action-surface-system-one.integration.test.ts',
    'test/integration/server/lilka/messages/action-surface-ai-sdk.integration.test.ts',
    'test/integration/server/lilka/messages/acp-action-surface-stdio.integration.test.ts',
  ],
  { cwd: process.cwd(), stdout: 'inherit', stderr: 'inherit' },
);
process.exitCode = await child.exited;
