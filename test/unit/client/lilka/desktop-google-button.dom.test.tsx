import { expect, it } from 'bun:test';

// Bun module mocks persist across files. Run browser-service fixtures in a separate
// process so they cannot replace AuthContext/service exports for the wider suite.
it('validates desktop Google button DOM in an isolated module registry', () => {
  const child = Bun.spawnSync([process.execPath, 'test', './test/fixtures/oauth/desktop-google-button.fixture.tsx'], {
    cwd: process.cwd(),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (child.exitCode !== 0) throw new Error(new TextDecoder().decode(child.stdout) + new TextDecoder().decode(child.stderr));
  expect(child.exitCode).toBe(0);
});
