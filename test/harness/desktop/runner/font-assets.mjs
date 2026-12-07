import { createHash } from 'node:crypto';
import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';
export async function validateFontAssets(assets = []) {
  if (!Array.isArray(assets) || assets.length > 4) throw Error('FONT_ASSETS_MAX4');
  const result = [];
  let total = 0;
  for (const asset of assets) {
    if (typeof asset !== 'string' || !path.isAbsolute(asset) || !/[.](ttf|otf|ttc)$/i.test(asset)) throw Error('FONT_ASSET_PATH_INVALID');
    const stat = await lstat(asset);
    if (!stat.isFile() || stat.isSymbolicLink() || (await realpath(asset)) !== asset) throw Error('FONT_ASSET_REGULAR_REQUIRED');
    total += stat.size;
    if (stat.size < 12 || total > 32 * 1024 * 1024) throw Error('FONT_ASSET_BYTES_INVALID');
    const handle = await open(asset, 'r');
    try {
      const actual = await handle.stat();
      if (actual.dev !== stat.dev || actual.ino !== stat.ino || actual.size !== stat.size) throw Error('FONT_ASSET_IDENTITY_CHANGED');
      const header = Buffer.alloc(4);
      await handle.read(header, 0, 4, 0);
      if (!['00010000', '4f54544f', '74746366', '74727565'].includes(header.toString('hex'))) throw Error('FONT_ASSET_MAGIC_INVALID');
      const hash = createHash('sha256');
      let bytes = 0;
      for await (const chunk of handle.createReadStream({ autoClose: false })) {
        bytes += chunk.length;
        if (bytes > stat.size) throw Error('FONT_ASSET_IDENTITY_CHANGED');
        hash.update(chunk);
      }
      const after = await handle.stat();
      if (bytes !== stat.size || after.mtimeMs !== stat.mtimeMs) throw Error('FONT_ASSET_IDENTITY_CHANGED');
      result.push({ path: asset, bytes, sha256: hash.digest('hex'), scope: 'exact-font-file-read-only' });
    } finally {
      await handle.close();
    }
  }
  return result;
}
