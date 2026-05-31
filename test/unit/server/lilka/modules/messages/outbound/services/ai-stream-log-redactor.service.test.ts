import { describe, expect, it } from 'bun:test';
import { AiStreamLogRedactorService } from '@/server/lilka/messages/outbound/services/ai-stream-log-redactor.service';

describe('AiStreamLogRedactorService', () => {
  const redactor = new AiStreamLogRedactorService();

  it('logs tool payload shape without serializing raw inputs or outputs', () => {
    const toolCallLog = redactor.formatChunk({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'read_file',
      input: { path: '/private/project/secret.txt', token: 'sk-live-secret' },
    } as any);
    const toolResultLog = redactor.formatChunk({
      type: 'tool-result',
      toolCallId: 'call-1',
      toolName: 'read_file',
      output: 'file contents with user secrets',
    } as any);

    expect(toolCallLog).toContain('id="call-1"');
    expect(toolCallLog).toContain('tool="read_file"');
    expect(toolCallLog).toContain('"keys":["path","token"]');
    expect(toolCallLog).not.toContain('/private/project/secret.txt');
    expect(toolCallLog).not.toContain('sk-live-secret');

    expect(toolResultLog).toContain('"type":"string"');
    expect(toolResultLog).toContain('"length":31');
    expect(toolResultLog).not.toContain('file contents with user secrets');
  });

  it('redacts tool error bodies and messages', () => {
    const errorLog = redactor.formatChunk({
      type: 'tool-error',
      toolCallId: 'call-2',
      toolName: 'bash',
      error: new Error('failed with Bearer secret-token in stderr'),
    } as any);

    expect(errorLog).toContain('id="call-2"');
    expect(errorLog).toContain('tool="bash"');
    expect(errorLog).toContain('"type":"error"');
    expect(errorLog).toContain('"name":"Error"');
    expect(errorLog).not.toContain('Bearer secret-token');
    expect(errorLog).not.toContain('stderr');
  });

  it('suppresses subagent tool-call logs because subagent input can contain full prompts', () => {
    expect(
      redactor.formatChunk({
        type: 'tool-call',
        toolCallId: 'call-3',
        toolName: 'spawn_subagent',
        input: { prompt: 'raw prompt' },
      } as any),
    ).toBeNull();
  });
});
