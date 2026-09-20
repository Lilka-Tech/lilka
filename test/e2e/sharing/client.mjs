import { compose } from './docker.mjs';

export async function rpc(instance, path, input, type = 'query') {
  const { output } = await compose(['exec', '-T', `lilka-${instance}`, 'bun', 'test/e2e/sharing/rpc.ts'], {
    input: JSON.stringify({ path, type, input }),
    capture: true,
  });
  let envelope;
  try {
    envelope = JSON.parse(output.trim());
  } catch {
    throw new Error(`[${instance}] ${path}: invalid transport ${output}`);
  }
  const result = JSON.parse(envelope.body);
  if (envelope.status >= 400 || result.error) throw new Error(`[${instance}] ${path}(${JSON.stringify(input)}): HTTP ${envelope.status} ${envelope.body}`);
  return result.result?.data;
}
export const mutate = (instance, path, input) => rpc(instance, path, input, 'mutation');
export async function eventually(label, observe, predicate, timeout = 12_000) {
  const deadline = Date.now() + timeout;
  let actual;
  while (Date.now() < deadline) {
    actual = await observe();
    // Transport has its own timeout; a slow read must not turn an expired
    // convergence budget into a successful assertion.
    if (Date.now() >= deadline) break;
    if (predicate(actual) && Date.now() < deadline) return actual;
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await Bun.sleep(Math.min(150, remaining));
  }
  throw new Error(`${label}: did not converge within ${timeout}ms; observed=${JSON.stringify(actual)}`);
}
