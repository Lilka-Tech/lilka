/**
 * Minimal /v1/systemone stub for hook System One E2E when Laya MLX is not installed.
 * Wire-compatible with TypeSafe/Jev/Laya HTTP shape; returns high noul probabilities.
 * Real Laya on :1235 takes precedence when reuseExistingServer is enabled in Playwright.
 */
import { createServer } from 'node:http';

const port = Number(process.env.LAYA_PORT ?? 1235);
const host = process.env.LAYA_HOST?.trim() || '127.0.0.1';

const server = createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, stub: true }));
    return;
  }
  if (req.method === 'POST' && req.url?.startsWith('/v1/systemone')) {
    let body = '';
    for await (const chunk of req) body += chunk;
    let parsed = {};
    try {
      parsed = JSON.parse(body);
    } catch {
      res.writeHead(400);
      res.end('invalid json');
      return;
    }
    const questions = parsed.questions && typeof parsed.questions === 'object' ? parsed.questions : {};
    const answers = {};
    for (const [id, question] of Object.entries(questions)) {
      const type = question?.type ?? 'noul';
      if (type === 'noul' || type === 'predicate') {
        answers[id] = { type: 'noul', noul: 0.92 };
      } else if (type === 'choice') {
        const first = Object.keys(question.criteria ?? {})[0] ?? 'yes';
        answers[id] = { type: 'choice', choice: first, confidence: 0.9, probabilities: { [first]: 0.9 } };
      } else if (type === 'score') {
        answers[id] = { type: 'score', score: 1.2, confidence: 0.8, probabilities: { 0: 0.1, 1: 0.7, 2: 0.2 } };
      }
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ model: parsed.model ?? 'stub', answers }));
    return;
  }
  res.writeHead(404);
  res.end('not found');
});

server.listen(port, host, () => {
  console.log(`[systemone-stub] listening on http://${host}:${port}`);
});
