import fs from 'node:fs';
import path from 'node:path';

const names = [
  'Aurora-TS-CSS',
  'Particles-TS-CSS',
  'Plasma-TS-CSS',
  'Grainient-TS-CSS',
  'LightRays-TS-CSS',
  'Waves-TS-CSS',
  'Threads-TS-CSS',
  'RippleGrid-TS-CSS',
  'SoftAurora-TS-CSS',
];

const root = path.resolve('src/client/lilka/components/react-bits');

for (const name of names) {
  const res = await fetch(`https://reactbits.dev/r/${name}.json`);
  if (!res.ok) throw new Error(`Failed ${name}: ${res.status}`);
  const manifest = await res.json();
  const folder = name.replace('-TS-CSS', '');
  for (const file of manifest.files ?? []) {
    const relPath = file.path.includes('/') ? file.path : `${folder}/${file.path}`;
    const outPath = path.join(root, relPath);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    let content = file.content ?? '';
    content = content.replace(/^'use client';\r?\n?/m, '');
    content = content.replace(/from '\.\/([^']+)'/g, "from '@/client/lilka/components/react-bits/$1'");
    content = content.replace(/import '\.\/([^']+)'/g, "import '@/client/lilka/components/react-bits/$1'");
    fs.writeFileSync(outPath, content);
    console.log('wrote', path.relative(process.cwd(), outPath));
  }
}
