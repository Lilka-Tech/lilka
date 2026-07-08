import { describe, expect, it } from 'bun:test';
import { ComputerUseToolsProvider } from '@/server/lilka/tools/outbound/tools/system/computer-use/computer-use.tools';

// This file intentionally does NOT mock node:child_process: computer_screenshot
// is read-only (macOS `screencapture`) and safe to exercise for real, unlike
// the mouse/keyboard/open-app tools covered with mocks in computer-use.tools.test.ts.
describe('ComputerUseToolsProvider — computer_screenshot (real screencapture)', () => {
  it('captures a real screenshot and returns base64 PNG data for each display', async () => {
    const provider = new ComputerUseToolsProvider();
    const tool = provider.build().computer_screenshot;

    const captures = (await tool.execute!({}, undefined)) as Array<{ type: string; mimeType: string; data: string; displayIndex: number }>;

    expect(Array.isArray(captures)).toBe(true);
    expect(captures.length).toBeGreaterThan(0);
    for (const capture of captures) {
      expect(capture.type).toBe('image');
      expect(capture.mimeType).toBe('image/png');
      expect(capture.data.length).toBeGreaterThan(0);
      // A real PNG file starts with the fixed 8-byte PNG signature.
      expect(Buffer.from(capture.data, 'base64').subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    }
  }, 20_000);

  it('toModelOutput renders every capture as multimodal file-data', async () => {
    const provider = new ComputerUseToolsProvider();
    const tool = provider.build().computer_screenshot;
    const captures = await tool.execute!({}, undefined);

    const formatted = tool.toModelOutput?.({ toolCallId: 'call-1', input: {}, output: captures }) as {
      type: string;
      value: Array<{ type: string; mediaType: string }>;
    };

    expect(formatted.type).toBe('content');
    expect(formatted.value.length).toBe((captures as unknown[]).length);
    for (const part of formatted.value) {
      expect(part.type).toBe('file-data');
      expect(part.mediaType).toBe('image/png');
    }
  }, 20_000);
});
