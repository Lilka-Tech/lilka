import { expect, it } from 'bun:test';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { historyLinuxContext } from '@/client/lilka/electron/history-linux-context';
import { LinuxAccessibilityProvider } from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/linux-accessibility.provider';

it.skipIf(process.platform !== 'linux' || process.env.LILKA_HISTORY_LINUX_AX !== '1')(
  'reads a real synthetic GTK window through AT-SPI without exposing password text',
  async () => {
    const run = promisify(execFile);
    const fixture = spawn(
      '/usr/bin/python3',
      [
        '-c',
        `import gi
gi.require_version('Gtk','3.0')
from gi.repository import Gtk, GLib
window=Gtk.Window(title='Lilka synthetic AX fixture')
box=Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
window.add(box)
entry=Gtk.Entry(); entry.set_text('SYNTHETIC_VISIBLE_NOTE'); box.pack_start(entry,True,True,0)
password=Gtk.Entry(); password.set_visibility(False); password.set_text('SYNTHETIC_SECRET_MUST_NOT_APPEAR'); box.pack_start(password,True,True,0)
window.connect('destroy',Gtk.main_quit)
window.show_all(); window.present()
GLib.timeout_add_seconds(25,Gtk.main_quit)
Gtk.main()
`,
      ],
      { stdio: 'ignore', env: { ...process.env, NO_AT_BRIDGE: '0' } },
    );
    const exited = new Promise<void>((resolve) => fixture.once('exit', () => resolve()));
    try {
      let windowId: string | undefined;
      for (let attempt = 0; attempt < 20 && !windowId; attempt++) {
        try {
          windowId = (await run('xdotool', ['search', '--name', '^Lilka synthetic AX fixture$'], { timeout: 1000 })).stdout.trim().split('\n')[0];
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }
      expect(windowId).toBeTruthy();
      await run('xdotool', ['windowactivate', '--sync', windowId!], { timeout: 3000 });
      const context = await historyLinuxContext(`window:${windowId}:0`, { sessionType: 'x11' });
      expect(context).toMatchObject({ windowId: Number(windowId), pid: fixture.pid, title: 'Lilka synthetic AX fixture' });
      expect(context?.appId).toMatch(/^\/usr\/bin\/python/);
      expect(await historyLinuxContext(`window:${windowId}:0`, { sessionType: 'wayland' })).toBeNull();
      const provider = new LinuxAccessibilityProvider(run);
      await expect(provider.getTree(undefined, 8, { pid: fixture.pid!, title: 'Wrong window' })).resolves.toMatchObject({
        ok: false,
        coverageIncomplete: true,
      });
      await expect(provider.getTree(undefined, 8, { pid: 1, title: 'Lilka synthetic AX fixture' })).resolves.toMatchObject({
        ok: false,
        coverageIncomplete: true,
      });
      let result = await provider.getTree(undefined, 8, context!);
      for (let attempt = 0; attempt < 10 && !result.ok && result.error === 'AT-SPI active window unavailable'; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        result = await provider.getTree(undefined, 8, context!);
      }
      expect(result).toMatchObject({ ok: true });
      expect(JSON.stringify(result)).toContain('SYNTHETIC_VISIBLE_NOTE');
      expect(JSON.stringify(result)).not.toContain('SYNTHETIC_SECRET_MUST_NOT_APPEAR');
      expect(JSON.stringify(result).toLowerCase()).toContain('secure');
    } finally {
      fixture.kill('SIGTERM');
      await exited;
    }
  },
  30_000,
);
