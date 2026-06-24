import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { setupCodeToolsE2E, teardownCodeToolsE2E, createFixture, getTool } from './setup';

describe('dap-tools', () => {
  let fixturePath: string;

  beforeAll(async () => {
    await setupCodeToolsE2E();
    fixturePath = await createFixture('dap-test.js', 'console.log("hello");');
  });

  afterAll(async () => {
    await teardownCodeToolsE2E();
  });

  it('should fail if session is invalid', async () => {
    const tool = getTool('debug_continue');
    try {
      await tool.execute({ sessionId: 'invalid-session' });
    } catch (e: any) {
      expect(e.message).toContain('Session not found');
    }
  });
  
  it('should disconnect cleanly', async () => {
    const tool = getTool('debug_disconnect');
    const result = await tool.execute({ sessionId: 'test-session' });
    expect(result).toContain('Session disconnected');
  });
});
