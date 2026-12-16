import { describe, expect, it } from 'bun:test';
import { extractImageMedia, toAiSdkMultimodalOutput, toMcpToolContentBlocks } from '@/server/shared/helpers/multimodal-tool-output.helper';

const TINY_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const TINY_PNG_DATA_URL = `data:image/png;base64,${TINY_PNG_B64}`;

describe('multimodal-tool-output helper', () => {
  it('extracts direct screenshot dataUrl into real AI SDK and MCP image blocks without raw base64 in text', () => {
    const payload = {
      screenshotId: 'shot-123',
      mimeType: 'image/png',
      dataUrl: TINY_PNG_DATA_URL,
      annotated: true,
      refs: ['s12345678-e1'],
    };

    const extracted = extractImageMedia(payload);
    expect(extracted.images).toEqual([{ mimeType: 'image/png', data: TINY_PNG_B64 }]);
    expect(JSON.stringify(extracted.sanitizedPayload)).not.toContain(TINY_PNG_B64);
    expect(JSON.stringify(extracted.sanitizedPayload)).toContain('shot-123');

    const aiOut = toAiSdkMultimodalOutput(payload);
    expect(aiOut.type).toBe('content');
    if (aiOut.type === 'content') {
      expect(aiOut.value[0]).toEqual({ type: 'image', data: TINY_PNG_B64, mimeType: 'image/png' });
      expect(aiOut.value[1]?.type).toBe('text');
      expect(String(aiOut.value[1]?.text)).toContain('shot-123');
    }

    const mcpBlocks = toMcpToolContentBlocks(payload);
    expect(mcpBlocks[0]).toEqual({ type: 'image', data: TINY_PNG_B64, mimeType: 'image/png' });
    expect(mcpBlocks[1]?.type).toBe('text');
  });

  it('extracts nested __lilkaMedia envelopes returned by code mode and work_browser_execute', () => {
    const payload = {
      tabId: 'tab-1',
      result: { title: 'Dashboard', screenshot: { imageIndex: 0 } },
      __lilkaMedia: [{ mimeType: 'image/jpeg', data: TINY_PNG_B64 }],
    };

    const mcpBlocks = toMcpToolContentBlocks(payload);
    expect(mcpBlocks[0]).toEqual({ type: 'image', data: TINY_PNG_B64, mimeType: 'image/jpeg' });
    expect(mcpBlocks[1]?.type).toBe('text');
    expect(mcpBlocks[1]?.type === 'text' ? mcpBlocks[1].text : '').toContain('Dashboard');
  });

  it('returns plain text blocks when no image media is present', () => {
    const plain = { ok: true, count: 3 };
    expect(toAiSdkMultimodalOutput(plain)).toEqual({ type: 'text', value: JSON.stringify(plain) });
    expect(toMcpToolContentBlocks(plain)).toEqual([{ type: 'text', text: JSON.stringify(plain, null, 2) }]);
  });
});
