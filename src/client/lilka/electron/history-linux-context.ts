import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { promisify } from 'node:util';

const execute = promisify(execFile);
export type LinuxHistoryContext = { appId: string; pid: number; windowId: number; title: string };

/** X11 metadata only. Wayland/XWayland must not silently inherit this binding. */
export async function historyLinuxContext(
  surfaceId: string,
  dependencies: {
    run?: typeof execute;
    executable?: (pid: number) => Promise<string>;
    sessionType?: string;
  } = {},
): Promise<LinuxHistoryContext | null> {
  if ((dependencies.sessionType ?? process.env.XDG_SESSION_TYPE) !== 'x11') return null;
  const selected = /^window:(\d+):\d+$/.exec(surfaceId);
  const windowId = selected ? Number(selected[1]) : NaN;
  if (!Number.isSafeInteger(windowId) || windowId <= 0 || windowId > 0xffffffff) return null;
  const run = dependencies.run ?? execute;
  const options = { timeout: 5000, maxBuffer: 16 * 1024 };
  const active = async () => {
    const { stdout } = await run('/usr/bin/xprop', ['-root', '_NET_ACTIVE_WINDOW'], options);
    const match = /^_NET_ACTIVE_WINDOW\(WINDOW\): window id # (0x[0-9a-f]+)\s*$/i.exec(String(stdout));
    return match ? Number(match[1]) : null;
  };
  try {
    if ((await active()) !== windowId) return null;
    const { stdout } = await run('/usr/bin/xprop', ['-id', String(windowId), '_NET_WM_PID', '_NET_WM_NAME'], options);
    const text = String(stdout);
    const pid = Number(/^_NET_WM_PID\(CARDINAL\) = (\d+)$/m.exec(text)?.[1]);
    const encodedTitle = /^_NET_WM_NAME\(UTF8_STRING\) = (".*")$/m.exec(text)?.[1];
    if (!Number.isSafeInteger(pid) || pid <= 0 || !encodedTitle) return null;
    const title: unknown = JSON.parse(encodedTitle);
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
    if (typeof title !== 'string' || title.length > 4096 || /[\x00-\x1f]/.test(title)) return null;
    const appId = await (dependencies.executable ?? ((id) => realpath(`/proc/${id}/exe`)))(pid);
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
    if (!appId.startsWith('/') || appId.length > 4096 || /[\x00-\x1f]/.test(appId) || (await active()) !== windowId) return null;
    return { appId, pid, windowId, title };
  } catch {
    return null;
  }
}
