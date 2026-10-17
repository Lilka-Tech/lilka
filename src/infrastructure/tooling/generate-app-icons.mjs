import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Native macOS tools resize the committed source; ICO embeds standard PNG frames.
const assets = path.resolve('src/assets/packaging');
const source = path.join(assets, 'icon-source.png');
const temporary = mkdtempSync(path.join(tmpdir(), 'lilka-icons-'));
const iconset = path.join(temporary, 'Lilka.iconset');
execFileSync('mkdir', ['-p', iconset]);
function resize(size, output) {
  execFileSync('sips', ['-z', String(size), String(size), source, '--out', output], { stdio: 'ignore' });
}
try {
  resize(1024, path.join(assets, 'icon.png'));
  for (const size of [16, 32, 48, 64, 128, 256, 512, 1024]) resize(size, path.join(assets, 'icons', `${size}x${size}.png`));
  for (const size of [16, 32, 128, 256, 512]) {
    resize(size, path.join(iconset, `icon_${size}x${size}.png`));
    resize(size * 2, path.join(iconset, `icon_${size}x${size}@2x.png`));
  }
  execFileSync('iconutil', ['-c', 'icns', iconset, '-o', path.join(assets, 'icon.icns')]);
  const sizes = [16, 32, 48, 64, 128, 256];
  const frames = sizes.map((size) => readFileSync(path.join(assets, 'icons', `${size}x${size}.png`)));
  const header = Buffer.alloc(6 + frames.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  let offset = header.length;
  frames.forEach((frame, index) => {
    const entry = 6 + index * 16;
    header[entry] = header[entry + 1] = sizes[index] % 256;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(frame.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += frame.length;
  });
  writeFileSync(path.join(assets, 'icon.ico'), Buffer.concat([header, ...frames]));
  console.log('Generated PNG, ICNS and ICO app icons.');
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
