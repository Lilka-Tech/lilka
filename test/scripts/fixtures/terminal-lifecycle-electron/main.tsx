import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { TerminalView } from '@/client/lilka/features/code/components/organisms/TerminalView/TerminalView';
import { callbacks, metrics } from './service';

const errors: string[] = [];
window.addEventListener('error', (event) => errors.push(String(event.error?.stack ?? event.message)));
window.addEventListener('unhandledrejection', (event) => errors.push(String(event.reason?.stack ?? event.reason)));
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
(window as any).__terminalQaPromise = (async () => {
  const root = createRoot(document.getElementById('root')!);
  let realXtermMounts = 0;
  let lateExits = 0;
  for (let cycle = 0; cycle < 30; cycle++) {
    flushSync(() => root.render(<TerminalView sessionId={`isolated-fixture-${cycle}`} active onExited={() => lateExits++} />));
    realXtermMounts += document.querySelectorAll('.xterm').length > 0 ? 1 : 0;
    const handlers = callbacks.at(-1);
    handlers?.onData({ data: '\x1b[32mfixture output\x1b[0m\r\n' });
    if (cycle % 2) await delay(25);
    flushSync(() => root.render(null));
    // Real callback objects retained by a transport despite unsubscribe.
    handlers?.onData({ data: 'late output after unmount' });
    metrics.lateCallbacks++;
    handlers?.onError(new Error('controlled late transport error'));
    metrics.lateCallbacks++;
    await delay(5);
  }
  root.unmount();
  await delay(100);
  return {
    cycles: 30,
    realXtermMounts,
    lateExits,
    metrics,
    errors,
    remainingXtermNodes: document.querySelectorAll('.xterm').length,
    userAgent: navigator.userAgent,
  };
})();
