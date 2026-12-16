import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const areas = ['website', 'desktop', 'api', 'native', 'quality', 'security', 'mutation'];
export function classifyImpact(files, complete = false) {
  const impact = Object.fromEntries(areas.map((area) => [area, complete]));
  const all = () => {
    for (const area of areas) impact[area] = true;
  };
  for (const file of files) {
    if (/^(docs\/|README\.md$|NOTICE$|LICENSE$)/.test(file)) continue;
    if (/^src\/assets\/marketplace\//.test(file)) continue;
    if (/^src\/infrastructure\/repo\/scripts\/marketplace\//.test(file)) {
      impact.quality = true;
      continue;
    }
    impact.quality = true;
    if (/^(src\/client\/website\/|src\/infrastructure\/repo\/scripts\/website\/|test\/unit\/client\/website\/|src\/assets\/brand\/)/.test(file))
      impact.website = true;
    else if (/^(src\/server\/api\/|src\/server\/runner\/|test\/(unit|integration)\/server\/(api|cloud|marketplace)\/)/.test(file)) impact.api = true;
    else if (/^src\/infrastructure\/native\//.test(file)) {
      impact.native = true;
      impact.desktop = true;
    } else if (
      /^(src\/client\/lilka\/|src\/server\/lilka\/|test\/(unit|integration)\/(client|server)\/lilka\/|test\/e2e\/(app|electron|lilka)\/|test\/harnesses\/)/.test(
        file,
      )
    )
      impact.desktop = true;
    else all(); // Shared, renamed/deleted or unclassified inputs fail open to full validation.
    if (/knowledge-labs|\/database\/|\/harness-fs\//.test(file)) impact.mutation = true;
  }
  return impact;
}
export function changedFiles(base, head = 'HEAD', cwd = process.cwd()) {
  if (!base || /^0+$/.test(base)) return null;
  try {
    return execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', base, head], { encoding: 'utf8', cwd, stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\0')
      .filter(Boolean);
  } catch {
    return null;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = changedFiles(process.env.CI_BASE_SHA, process.env.GITHUB_SHA ?? 'HEAD');
  const impact = classifyImpact(files ?? [], files === null || process.argv.includes('--full'));
  if (process.env.GITHUB_REF === 'refs/heads/main' && (impact.desktop || impact.website || impact.api)) impact.security = true;
  console.log(JSON.stringify(impact, null, 2));
  if (process.env.GITHUB_OUTPUT) for (const [key, value] of Object.entries(impact)) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## Impact\n\n${Object.entries(impact)
        .map(([key, value]) => `- ${key}: ${value ? 'required' : 'not affected'}`)
        .join('\n')}\n`,
    );
}
