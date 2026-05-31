import { describe, expect, it } from 'bun:test';
import { DEFAULT_TERMINAL_SESSION_POLICY } from '@/server/lilka/terminal/domain/policies/terminal-session.policy';
import { TerminalWriteInput } from '@/server/lilka/terminal/inbound/dtos/terminal.dto';

describe('terminal.dto', () => {
  it('accepts terminal input within the byte limit', () => {
    const result = TerminalWriteInput.safeParse({
      sessionId: '550e8400-e29b-41d4-a716-446655440000',
      data: 'x'.repeat(DEFAULT_TERMINAL_SESSION_POLICY.maxInputBytes),
    });

    expect(result.success).toBe(true);
  });

  it('rejects terminal input above the byte limit', () => {
    const result = TerminalWriteInput.safeParse({
      sessionId: '550e8400-e29b-41d4-a716-446655440000',
      data: 'x'.repeat(DEFAULT_TERMINAL_SESSION_POLICY.maxInputBytes + 1),
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(`Terminal input exceeds maximum ${DEFAULT_TERMINAL_SESSION_POLICY.maxInputBytes} bytes`);
  });
});
