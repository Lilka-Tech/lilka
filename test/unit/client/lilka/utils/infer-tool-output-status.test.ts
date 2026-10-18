import { describe, expect, it } from 'bun:test';
import { extractStructuredToolErrorMessage, inferToolOutputStatus } from '@/client/lilka/utils/infer-tool-output-status';

describe('inferToolOutputStatus', () => {
  it('marks list results as done even when payload mentions error in content', () => {
    const output = JSON.stringify([
      { id: '1', name: 'Agent', systemPrompt: 'Help the user fix errors in their code' },
      { id: '2', name: 'Not Found Handler', description: 'Handles resource not found cases' },
    ]);
    expect(inferToolOutputStatus(output)).toBe('done');
    expect(extractStructuredToolErrorMessage(output)).toBeUndefined();
  });

  it('uses exitCode for run_shell results instead of regex on output text', () => {
    const success = JSON.stringify({
      exitCode: 0,
      output: 'grep: error: no matches found',
      signal: null,
      timedOut: false,
    });
    const failure = JSON.stringify({
      exitCode: 1,
      output: 'command failed',
      signal: null,
      timedOut: false,
    });

    expect(inferToolOutputStatus(success)).toBe('done');
    expect(extractStructuredToolErrorMessage(success)).toBeUndefined();
    expect(inferToolOutputStatus(failure)).toBe('error');
    expect(extractStructuredToolErrorMessage(failure)).toBe('command failed');
  });

  it('detects explicit structured tool errors', () => {
    const output = JSON.stringify({ error: 'Connection refused' });
    expect(inferToolOutputStatus(output)).toBe('error');
    expect(extractStructuredToolErrorMessage(output)).toBe('Connection refused');
  });

  it('detects plain-text tool failures without scanning JSON list payloads', () => {
    expect(inferToolOutputStatus('Error: file not found')).toBe('error');
    expect(extractStructuredToolErrorMessage('Error: file not found')).toBe('Error: file not found');
  });

  it('returns undefined while output is still pending', () => {
    expect(inferToolOutputStatus(undefined)).toBeUndefined();
  });
});

it('shares the execution taxonomy for typed browser/AX failures and expected negative answers', () => {
  expect(inferToolOutputStatus(JSON.stringify({ success: false, found: false }))).toBe('done');
  expect(inferToolOutputStatus(JSON.stringify({ ok: false, available: false }))).toBe('done');
  expect(inferToolOutputStatus(JSON.stringify({ ok: false, errorCode: 'AX_TIMEOUT', error: 'timeout' }))).toBe('error');
  const browser = JSON.stringify({ success: false, error: { code: 'stale_ref', message: 'Take a fresh snapshot' } });
  expect(inferToolOutputStatus(browser)).toBe('error');
  expect(extractStructuredToolErrorMessage(browser)).toBe('Take a fresh snapshot');
});
