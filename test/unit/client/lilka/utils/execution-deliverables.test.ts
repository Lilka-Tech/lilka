import { describe, expect, it } from 'bun:test';
import { executionDeliverables, recordedFileInsideProject } from '@/client/lilka/utils/execution-deliverables';
import type { AgentMsgToolCall } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';

const file = (path: string, extra: Partial<AgentMsgToolCall> = {}): AgentMsgToolCall => ({
  id: path,
  name: 'file_write',
  input: JSON.stringify({ path, content: 'new' }),
  out: 'Successfully wrote file',
  status: 'done',
  ...extra,
});
describe('recorded execution deliverables', () => {
  it('accepts explicit file effects from a tool result, without treating a directory listing as a change', () => {
    const call = file('/p/unused', {
      name: 'custom_writer',
      out: '{"files":[{"path":"/p/created","change":"created"},{"path":"/p/read"},{"path":"/p/deleted","change":"deleted"}]}',
    });
    const entries = executionDeliverables([call]);
    expect(entries.map((entry) => entry.path)).toEqual(['/p/created', undefined]);
    expect(entries[0].call.id).toBe(call.id);
    expect(executionDeliverables([{ ...call, status: 'error' }])[0].kind).toBe('pending');
  });
  it('does not invent files from prose, read operations or a Git workspace inventory', () => {
    expect(executionDeliverables([])).toEqual([]);
    expect(executionDeliverables([file('/p/old.txt', { name: 'constructor' })])).toEqual([]);
    expect(executionDeliverables([file('/p/old.txt', { name: 'file_read' }), file('/p/old.txt', { name: 'git_status', out: 'modified /p/old.txt' })])).toEqual(
      [],
    );
  });
  it('retains the actual call identity of multiple files without merging another execution', () => {
    const a = file('/p/a.txt');
    const b = file('/p/b.txt');
    expect(executionDeliverables([a, b]).map((entry) => [entry.path, entry.call.id, entry.kind])).toEqual([
      ['/p/a.txt', a.id, 'file'],
      ['/p/b.txt', b.id, 'file'],
    ]);
    expect(executionDeliverables([b]).map((entry) => entry.path)).toEqual(['/p/b.txt']);
  });
  it('requires a terminal successful tool result before claiming a file operation', () => {
    for (const extra of [
      { status: 'running' },
      { status: 'denied' },
      { out: undefined },
      { awaitingConfirmation: true },
      { out: '{"type":"tool-output-denied"}' },
      { out: '{"success":false}' },
    ] as Partial<AgentMsgToolCall>[]) {
      expect(executionDeliverables([file('/p/a', extra)])[0].kind).toBe('pending');
    }
  });
  it('only calls an explicitly recorded validation with exit code zero passed', () => {
    const validation = file('/p/a', { name: 'run_validation', input: '{"command":"bun test"}', out: '{"passed":true,"exitCode":0}' });
    expect(executionDeliverables([validation])[0].passed).toBe(true);
    for (const out of ['{"passed":false,"exitCode":1}', '{"passed":true}', '{}']) expect(executionDeliverables([{ ...validation, out }])[0].passed).toBe(false);
  });
  it('preserves a successful file alongside a failed test as separate evidence', () => {
    const result = executionDeliverables([file('/p/a'), file('/p/test', { name: 'run_validation', out: '{"passed":false,"exitCode":1}', status: 'error' })]);
    expect(result.map((entry) => entry.kind)).toEqual(['file', 'validation']);
    expect(result[1].passed).toBe(false);
  });
  it('rejects sibling projects, relative paths, traversal and unconfigured roots for file links', () => {
    expect(recordedFileInsideProject('/project/a.txt', '/project/')).toBe(true);
    for (const path of ['/project-other/a', '/project/../secret', '/project/./a', 'a.txt', '/project/a\u0000.txt'])
      expect(recordedFileInsideProject(path, '/project')).toBe(false);
    expect(recordedFileInsideProject('/a', '/')).toBe(false);
  });
});
