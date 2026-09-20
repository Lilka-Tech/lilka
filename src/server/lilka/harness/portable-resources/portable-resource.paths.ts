import { posix } from 'node:path';
import { PortableSlugSchema } from './portable-resource.schemas';

const assertSegment = (value: string) => PortableSlugSchema.parse(value.toLocaleLowerCase());

export const PortableResourcePaths = {
  instructions: 'agents.md',
  skill(skillId: string): string {
    return posix.join('skills', assertSegment(skillId), 'skill.md');
  },
  guide(typeSlug: string, guideId: string): string {
    if (typeSlug === 'project-instructions') throw new Error('project-instructions is represented by agents.md');
    return posix.join('guides', assertSegment(typeSlug), `${assertSegment(guideId)}.md`);
  },
  guideType(typeSlug: string): string {
    return posix.join('guides', assertSegment(typeSlug), '_type.md');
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
