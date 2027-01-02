import { posix } from 'node:path';
import { DOTAGENTS_LAYOUT } from '@/server/shared/dotagents/dotagents-slug';
import { PortableSlugSchema } from './portable-resource.schemas';

const assertSegment = (value: string) => PortableSlugSchema.parse(value.toLocaleLowerCase());

export const PortableResourcePaths = {
  skill(skillSlug: string): string {
    return posix.join('skills', assertSegment(skillSlug), 'skill.md');
  },
  agent(agentSlug: string): string {
    return posix.join('agents', assertSegment(agentSlug), 'agent.md');
  },
  agentConversation(agentSlug: string, conversationSlug: string): string {
    return posix.join('agents', assertSegment(agentSlug), 'conversations', `${assertSegment(conversationSlug)}.md`);
  },
  line(lineSlug: string): string {
    return posix.join('lines', assertSegment(lineSlug), 'line.md');
  },
  lineConversation(lineSlug: string, conversationSlug: string): string {
    return posix.join('lines', assertSegment(lineSlug), 'conversations', `${assertSegment(conversationSlug)}.md`);
  },
  lineTask(lineSlug: string, taskSlug: string): string {
    return posix.join('lines', assertSegment(lineSlug), 'tasks', `${assertSegment(taskSlug)}.md`);
  },
  command(commandSlug: string): string {
    return posix.join('commands', `${assertSegment(commandSlug)}.md`);
  },
  trigger(triggerSlug: string): string {
    return posix.join('triggers', `${assertSegment(triggerSlug)}.md`);
  },
  evalProposal(proposalSlug: string): string {
    return posix.join(DOTAGENTS_LAYOUT.evalProposalsDir, `${assertSegment(proposalSlug)}.md`);
  },
  evalSuite(suiteSlug: string): string {
    return posix.join(DOTAGENTS_LAYOUT.evalSuitesDir, assertSegment(suiteSlug), 'suite.yaml');
  },
  fallbackConversation(conversationSlug: string): string {
    return posix.join('conversations', `${assertSegment(conversationSlug)}.md`);
  },
  operationalMemory(relativePath: string): string {
    const normalized = posix.normalize(relativePath.replaceAll('\\', '/'));
    if (normalized.startsWith('../') || posix.isAbsolute(normalized) || normalized === 'investigative' || normalized.startsWith('investigative/')) {
      throw new Error('Operational memory path is outside its owned subtree');
    }
    return posix.join(DOTAGENTS_LAYOUT.memoryDir, normalized);
  },
  investigativeMemory(drawerId: string): string {
    return posix.join(DOTAGENTS_LAYOUT.memoryDir, 'investigative', `${assertSegment(drawerId)}.md`);
  },
};
