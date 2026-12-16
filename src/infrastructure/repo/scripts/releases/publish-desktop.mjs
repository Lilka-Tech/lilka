import { spawnSync } from 'node:child_process';
import { copyFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertCompleteRelease, assertPlatformAssets } from './desktop-assets.mjs';

function runGh(args) {
  const result = spawnSync('gh', args, { encoding: 'utf8', timeout: 600000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`gh ${args[0]} ${args[1]} failed: ${result.stderr}`);
  return result.stdout;
}
export function executeRelease({
  mode,
  tag,
  sourceSha,
  eventName,
  platform,
  gh = runGh,
  directory = path.resolve('dist-electron-out'),
  reportPath = 'dist-bundle-report.json',
}) {
  const repository = 'Lilka-Tech/lilka';
  if (!tag || !/^v\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(tag)) throw new Error('Expected release tag (e.g. v0.1.0)');
  if (eventName === 'pull_request') throw new Error('Pull requests cannot modify releases');
  function draft() {
    const release = JSON.parse(gh(['release', 'view', tag, '--repo', repository, '--json', 'isDraft,assets']));
    if (!release.isDraft) throw new Error('Refusing to modify an already published release');
    return release;
  }
  if (mode === 'prepare') {
    const existing = JSON.parse(gh(['release', 'list', '--repo', repository, '--limit', '100', '--json', 'tagName,isDraft']));
    if (existing.some((release) => release.tagName === tag)) draft();
    else
      gh([
        'release',
        'create',
        tag,
        '--repo',
        repository,
        '--target',
        sourceSha,
        '--draft',
        '--title',
        `Lilka ${tag}`,
        '--notes',
        `Desktop release ${tag} built from Lilka-Tech/lilka commit ${sourceSha}.`,
      ]);
  } else if (mode === 'upload') {
    draft();
    const files = readdirSync(directory).filter((name) => /\.(exe|dmg|zip|AppImage|blockmap)$/.test(name) || /^latest.*\.yml$/.test(name));
    assertPlatformAssets(files, platform);
    const report = `dist-bundle-report-${platform}.json`;
    copyFileSync(reportPath, path.join(directory, report));
    files.push(report);
    for (const file of files) {
      if (!statSync(path.join(directory, file)).size) throw new Error(`Empty release asset: ${file}`);
    }
    gh(['release', 'upload', tag, '--repo', repository, '--clobber', ...files.map((file) => path.join(directory, file))]);
  } else if (mode === 'publish') {
    assertCompleteRelease(draft().assets);
    gh(['release', 'edit', tag, '--repo', repository, '--draft=false', '--latest']);
  } else throw new Error('Expected prepare, upload or publish');
  console.log(`Desktop release ${mode} completed for ${tag}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  executeRelease({
    mode: process.argv[2],
    tag: process.env.RELEASE_TAG,
    sourceSha: process.env.SOURCE_SHA,
    eventName: process.env.GITHUB_EVENT_NAME,
    platform: process.env.RUNNER_OS,
  });
}
