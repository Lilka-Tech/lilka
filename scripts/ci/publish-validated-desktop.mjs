import { readFileSync } from 'node:fs';
import { executeRelease } from '../releases/publish-desktop.mjs';

const platforms = ['Linux', 'Windows', 'macOS'];
const metadata = platforms.map((platform) => JSON.parse(readFileSync(`validated-desktop/desktop-${platform}/release-source.json`, 'utf8')));
if (metadata.some((m) => m.sha !== process.env.GITHUB_SHA || m.tag !== metadata[0].tag))
  throw new Error('Platform artifacts do not match the validated SHA/version');
const options = { tag: metadata[0].tag, sourceSha: process.env.GITHUB_SHA, eventName: process.env.GITHUB_EVENT_NAME };
executeRelease({ ...options, mode: 'prepare' });
for (const platform of platforms)
  executeRelease({
    ...options,
    platform,
    mode: 'upload',
    directory: `validated-desktop/desktop-${platform}/dist-electron-out`,
    reportPath: `validated-desktop/desktop-${platform}/dist-bundle-report.json`,
  });
executeRelease({ ...options, mode: 'publish' });
