/**
 * Minimal tRPC-over-HTTP client for the isolated demo Lilka server.
 * Procedures are addressed as `<router>.<procedure>` (e.g. `projectRouter.createProject`).
 */
export function createTrpc(baseUrl) {
  const root = baseUrl.replace(/\/$/, '');

  async function parse(response, path) {
    const text = await response.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw new Error(`${path}: non-JSON response (${response.status}): ${text.slice(0, 300)}`);
    }
    if (body.error) throw new Error(`${path}: ${body.error.message ?? JSON.stringify(body.error)}`);
    return body.result?.data;
  }

  return {
    async query(path, input) {
      const search = input === undefined ? '' : `?input=${encodeURIComponent(JSON.stringify(input))}`;
      const response = await fetch(`${root}/trpc/${path}${search}`);
      return parse(response, path);
    },
    async mutate(path, input) {
      const response = await fetch(`${root}/trpc/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input ?? {}),
      });
      return parse(response, path);
    },
  };
}
