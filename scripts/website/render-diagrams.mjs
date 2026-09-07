import { readFileSync, writeFileSync } from 'node:fs';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';

const root = 'src/client/website/public/assets';
GlobalFonts.registerFromPath(`${root}/fonts/Inter.ttf`, 'Inter');
GlobalFonts.registerFromPath(`${root}/fonts/DMMono-Regular.ttf`, 'DM Mono');
for (const slug of ['section-02-problem', 'section-06-sharing', 'section-07-local-cloud']) {
  const source = readFileSync(`${root}/diagrams/${slug}.svg`);
  const image = await loadImage(source);
  const canvas = createCanvas(image.width * 2, image.height * 2);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  writeFileSync(`${root}/diagrams/${slug}.png`, canvas.encodeSync('png'));
  writeFileSync(`${root}/diagrams/${slug}.webp`, canvas.encodeSync('webp', 85));
}
