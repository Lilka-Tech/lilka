import { describe, expect, it } from 'bun:test';
describe('lilka cloud CLI', () => {
  it('requires the API key from environment and never from argv', () => { const source = require('node:fs').readFileSync('src/cli/lilka-cloud.ts', 'utf8'); expect(source).toContain('process.env.LILKA_API_KEY'); expect(source).not.toContain("value('--api-key')"); });
});
