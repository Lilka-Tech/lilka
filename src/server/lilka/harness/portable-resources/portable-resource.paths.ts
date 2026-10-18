import { posix } from 'node:path';
import { PortableSlugSchema } from './portable-resource.schemas';

const assertSegment = (value: string) => PortableSlugSchema.parse(value.toLocaleLowerCase());

export const PortableResourcePaths = {
  skill(skillId: string): string {
    return posix.join('skills', assertSegment(skillId), 'skill.md');
  },
  agent(agentId: string): string {
    return posix.join('lilka-agents', assertSegment(agentId), 'agent.md');
  },
  agency(agencyId: string): string {
    return posix.join('agencies', assertSegment(agencyId), 'agency.md');
  },
  operationalMemory(relativePath: string): string {
    const normalized = posix.normalize(relativePath.replaceAll('\\', '/'));
    if (normalized.startsWith('../') || posix.isAbsolute(normalized) || normalized === 'investigative' || normalized.startsWith('investigative/')) {
      throw new Error('Operational memory path is outside its owned subtree');
    }
    return posix.join('memories', normalized);
  },
  investigativeMemory(drawerId: string): string {
    return posix.join('memories', 'investigative', `${assertSegment(drawerId)}.md`);
  },
};
