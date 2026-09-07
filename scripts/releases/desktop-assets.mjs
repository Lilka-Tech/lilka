export const platformAssets = {
  Linux: ['Lilka-linux-x86_64.AppImage', 'latest-linux.yml'],
  macOS: ['Lilka-mac-arm64.dmg', 'Lilka-mac-arm64.zip', 'latest-mac.yml', 'Lilka-mac-arm64.dmg.blockmap', 'Lilka-mac-arm64.zip.blockmap'],
  Windows: ['Lilka-win-x64.exe', 'latest.yml', 'Lilka-win-x64.exe.blockmap'],
};
export function assertPlatformAssets(names, platform) {
  const expected = platformAssets[platform];
  if (!expected) throw new Error(`Unsupported release platform: ${platform}`);
  for (const name of expected) if (!names.includes(name)) throw new Error(`Missing ${platform} release asset: ${name}`);
}
export function assertCompleteRelease(assets) {
  const names = assets.filter((asset) => asset.size > 0).map((asset) => asset.name);
  for (const platform of Object.keys(platformAssets)) {
    assertPlatformAssets(names, platform);
    if (!names.includes(`dist-bundle-report-${platform}.json`)) throw new Error(`Missing ${platform} bundle report`);
  }
}
