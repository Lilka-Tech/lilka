import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import { removePortableSkill } from '@/server/lilka/harness/portable-resources/portable-skill-publication';

const phase = process.env.SKILL_CRASH_PHASE;
function crash(point: string) {
  if (phase === point) process.kill(process.pid, 'SIGKILL');
}
class InterruptedFilesystem extends PortableFilesystem {
  override async writeTextAtomic(root: string, path: string, content: string) {
    await super.writeTextAtomic(root, path, content);
    if (path.startsWith('.lilka-skill-transactions/') && path.endsWith('/skill.md')) crash('staging');
    if (path === '.lilka-skill-publication.json') crash('journal');
  }
  override async rename(root: string, from: string, to: string) {
    await super.rename(root, from, to);
    if (from === 'skills/release') crash('backup');
    if (from === 'skills/release') crash('deletion');
    if (to === 'skills/release') crash('published');
  }
  override async remove(root: string, path: string) {
    await super.remove(root, path);
    if (path === '.lilka-skill-publication.json') crash('committed');
  }
}

if (phase === 'deletion') await removePortableSkill(process.env.SKILL_CRASH_ROOT!, new InterruptedFilesystem(), 'skills/release');
else
  await new PortableConfigurationStore(new InterruptedFilesystem()).writeSkill(process.env.SKILL_CRASH_ROOT!, {
    id: 'release',
    files: [
      { path: 'SKILL.md', content: '# New package' },
      { path: 'nested/script.txt', content: 'new script' },
    ],
  });
throw new Error('The test failed to terminate at the requested publication boundary');
