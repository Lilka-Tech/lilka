import { pathToFileURL } from 'node:url';

function normalizeImpact(input) {
  const impact = {};
  for (const area of ['website', 'desktop', 'api', 'native', 'quality', 'security', 'mutation']) {
    if (![true, false, 'true', 'false'].includes(input?.[area])) throw new Error(`Missing or invalid impact: ${area}`);
    impact[area] = input[area] === true || input[area] === 'true';
  }
  return impact;
}
export function assertGate(input, jobs) {
  const impact = normalizeImpact(input);
  const expected = {
    quality: impact.quality,
    coverage: impact.desktop || impact.api || impact.native,
    tests: impact.desktop || impact.api || impact.native,
    media: impact.desktop || impact.native,
    native: impact.desktop || impact.native,
    cloud: impact.api,
    website: impact.website,
    desktop: impact.desktop,
    ui: impact.desktop,
    security: impact.security,
    mutation: impact.mutation,
  };
  for (const [job, required] of Object.entries(expected)) {
    const result = jobs[job]?.result;
    if (required ? result !== 'success' : !['success', 'skipped'].includes(result)) throw new Error(`${job}: ${result ?? 'missing'} (required=${required})`);
  }
}
export function assertPromotion({ event, ref, sha, latest, gate }) {
  if (!['push', 'workflow_dispatch'].includes(event) || ref !== 'refs/heads/main' || gate !== 'success' || !sha || sha !== latest) {
    throw new Error('Publication requires successful validation of the current main SHA');
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const impact = JSON.parse(process.env.CI_IMPACT);
  assertGate(impact, JSON.parse(process.env.CI_JOBS));
}
