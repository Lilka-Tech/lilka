import { describe, expect, it } from 'bun:test';
import { formatAssistantBodyAsZedMarkdown, parseZedThreadMarkdown } from '@/server/shared/dotagents';

describe('Zed thread codec tool call input preservation', () => {
  it('round-trips tool-call input arguments alongside JSON and terminal outputs', () => {
    const markdown = formatAssistantBodyAsZedMarkdown({
      content: 'Done.',
      streamParts: [
        { type: 'reasoning-delta', text: 'Checking onboarding state.' },
        {
          type: 'tool-call',
          toolCallId: 'tc-1',
          toolName: 'read_file',
          input: { path: 'src/client/lilka/features/home/home-onboarding-state.ts', startLine: 1 },
        },
        {
          type: 'tool-result',
          toolCallId: 'tc-1',
          toolName: 'read_file',
          output: { lines: 73, ok: true },
        },
        {
          type: 'tool-call',
          toolCallId: 'tc-2',
          toolName: 'run_command',
          input: { command: 'bun test' },
        },
        {
          type: 'tool-error',
          toolCallId: 'tc-2',
          toolName: 'run_command',
          error: 'Command failed with exit code 1',
        },
        { type: 'text-delta', text: 'Done.' },
      ],
    });

    expect(markdown).toContain('Input:');
    expect(markdown).toContain('"command": "bun test"');
    expect(markdown).toContain('Output:');

    const parsed = parseZedThreadMarkdown(`## Assistant\n\n${markdown}`);
    const parts = parsed.messages.flatMap((msg) => msg.streamParts ?? []);
    const readCall = parts.find((p) => p.type === 'tool-call' && p.toolName === 'read_file');
    const readResult = parts.find((p) => p.type === 'tool-result' && p.toolName === 'read_file');
    const cmdCall = parts.find((p) => p.type === 'tool-call' && p.toolName === 'run_command');
    const cmdError = parts.find((p) => p.type === 'tool-error' && p.toolName === 'run_command');

    expect(readCall?.input).toEqual({ path: 'src/client/lilka/features/home/home-onboarding-state.ts', startLine: 1 });
    expect(readResult?.output).toEqual({ lines: 73, ok: true });
    expect(cmdCall?.input).toEqual({ command: 'bun test' });
    expect(String(cmdError?.error ?? '')).toContain('Command failed with exit code 1');
  });

  it('keeps backwards compatibility with output-only tool calls without Input blocks', () => {
    const parsed = parseZedThreadMarkdown(`## Assistant\n\n**Tool Call: read_file**\nStatus: Completed\n\n\`\`\`json\n{"lines": 10}\n\`\`\`\n`);
    const parts = parsed.messages.flatMap((msg) => msg.streamParts ?? []);
    const call = parts.find((p) => p.type === 'tool-call');
    const result = parts.find((p) => p.type === 'tool-result');
    expect(call?.input).toEqual({});
    expect(result?.output).toEqual({ lines: 10 });
  });
});
