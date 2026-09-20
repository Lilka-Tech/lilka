import { describe, expect, it, mock } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { ComputerUseToolsProvider } from '@/server/lilka/tools/outbound/tools/system/computer-use/computer-use.tools';
import { ComputerUseServiceFactory } from '@/server/lilka/tools/outbound/tools/system/computer-use/service.factory';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const robotStub = {
  moveMouse: () => {},
  mouseClick: () => {},
  mouseToggle: () => {},
  typeString: () => {},
  keyTap: () => {},
};

function screenshotFactory() {
  const execFileAsync = mock(async (file: string, args: string[]) => {
    expect(file).toBe('screencapture');
    expect(args).toEqual(['-x', '-t', 'png', expect.any(String)]);
    await writeFile(args[3]!, PNG_SIGNATURE);
    return { stdout: '', stderr: '' };
  });
  const factory = new ComputerUseServiceFactory('macos', {
    loadNative: () => null,
    robot: robotStub,
    execFileAsync,
  });
  return { factory, execFileAsync };
}

describe('ComputerUseToolsProvider — computer_screenshot', () => {
  it('captures screenshots via screencapture and returns base64 PNG data', async () => {
    const { factory, execFileAsync } = screenshotFactory();
    const tool = new ComputerUseToolsProvider(factory).build().computer_screenshot;

    const captures = (await tool.execute!({}, undefined)) as Array<{ type: string; mimeType: string; data: string; displayIndex: number }>;

    expect(Array.isArray(captures)).toBe(true);
    expect(captures.length).toBe(1);
    expect(captures[0].type).toBe('image');
    expect(captures[0].mimeType).toBe('image/png');
    expect(captures[0].data.length).toBeGreaterThan(0);
    expect(Buffer.from(captures[0].data, 'base64').subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(execFileAsync).toHaveBeenCalledTimes(1);
  });

  it('toModelOutput renders every capture as multimodal file-data', async () => {
    const { factory } = screenshotFactory();
    const tool = new ComputerUseToolsProvider(factory).build().computer_screenshot;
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
  });
});
