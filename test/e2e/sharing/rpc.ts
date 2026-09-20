// Runs inside the installation so the real server keeps its loopback boundary.
const { path, type, input } = JSON.parse(await Bun.stdin.text());
const url = new URL(`/trpc/${path}`, 'http://127.0.0.1:3000');
if (type === 'query' && input !== undefined) url.searchParams.set('input', JSON.stringify(input));
const response = await fetch(url, {
  signal: AbortSignal.timeout(path === 'memoryRouter.installRuntime' ? 180_000 : 30_000),
  ...(type === 'query'
    ? {}
    : {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input ?? {}),
      }),
});
console.log(JSON.stringify({ status: response.status, body: await response.text() }));
