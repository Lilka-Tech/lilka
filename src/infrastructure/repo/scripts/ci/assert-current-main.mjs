import { assertPromotion } from './gate.mjs';

const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/git/ref/heads/main`, {
  headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, Accept: 'application/vnd.github+json' },
});
if (!response.ok) throw new Error(`Cannot verify main: ${response.status}`);
assertPromotion({
  event: process.env.GITHUB_EVENT_NAME,
  ref: process.env.GITHUB_REF,
  sha: process.env.GITHUB_SHA,
  latest: (await response.json()).object.sha,
  gate: process.env.CI_GATE,
});
