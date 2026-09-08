import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveHistoryDocumentPath } from '@/server/shared/helpers/history-document-path';
import { historyMacContext } from './history-mac-context';

const execute = promisify(execFile);
type Context = { appId: string; pid: number; windowId: number };
const script = `function run(argv) {
  var se = Application('System Events');
  var processes = se.applicationProcesses.whose({unixId: Number(argv[0])});
  if (processes.length !== 1 || !processes[0].frontmost()) return 'null';
  var window = processes[0].windows[0];
  var number = window.attributes.byName('AXWindowNumber').value();
  if (Number(number) !== Number(argv[1])) return 'null';
  var document = window.attributes.byName('AXDocument').value();
  return JSON.stringify(typeof document === 'string' ? document : null);
}`;

/** Unsupported AXDocument/AXWindowNumber or denied automation yields no path.
 * Never substitute the title, application executable, or guessed working folder. */
export async function historyMacDocumentPath(
  surfaceId: string,
  expected: Context,
  dependencies: {
    context?: typeof historyMacContext;
    run?: typeof execute;
    resolve?: typeof resolveHistoryDocumentPath;
  } = {},
): Promise<string | null> {
  const surface = /^window:(\d+):\d+$/.exec(surfaceId);
  if (
    !Number.isSafeInteger(expected.pid) ||
    expected.pid <= 0 ||
    !Number.isSafeInteger(expected.windowId) ||
    expected.windowId <= 0 ||
    !expected.appId ||
    !surface ||
    Number(surface[1]) !== expected.windowId
  )
    return null;
  const context = dependencies.context ?? historyMacContext;
  const matches = (actual: Context | null) => actual?.appId === expected.appId && actual.pid === expected.pid && actual.windowId === expected.windowId;
  try {
    if (!matches(await context(surfaceId))) return null;
    const { stdout } = await (dependencies.run ?? execute)('osascript', ['-l', 'JavaScript', '-e', script, String(expected.pid), String(expected.windowId)], {
      timeout: 5000,
      maxBuffer: 16384,
    });
    const value: unknown = JSON.parse(String(stdout));
    if (typeof value !== 'string' || !matches(await context(surfaceId))) return null;
    const canonical = await (dependencies.resolve ?? resolveHistoryDocumentPath)(value);
    return canonical && matches(await context(surfaceId)) ? canonical : null;
  } catch {
    return null;
  }
}
