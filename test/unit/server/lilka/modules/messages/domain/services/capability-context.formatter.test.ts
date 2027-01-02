import { describe, expect, it } from 'bun:test';
import {
  buildDirectSkillInstructionBlocks,
  explicitSkillDelivery,
  formatDirectSkillInstructions,
} from '@/server/lilka/messages/domain/services/capability-context';

describe('formatDirectSkillInstructions', () => {
  it('retains explicit skill bodies once and excludes empty attachments from suppression', () => {
    const delivered = explicitSkillDelivery([
      { type: 'text', text: 'Request' },
      { type: 'file', url: 'skill://explicit/SKILL.md', mediaType: 'text/markdown', textPreview: 'EXPLICIT BODY' },
      { type: 'file', url: 'skill://explicit/SKILL.md', mediaType: 'text/markdown', textPreview: 'EXPLICIT BODY' },
      { type: 'file', url: 'skill://empty/SKILL.md', mediaType: 'text/markdown', textPreview: ' ' },
      { type: 'file', url: 'file:///other.md', mediaType: 'text/markdown', textPreview: 'OTHER CONTENT' },
    ]);
    expect(delivered).toEqual({ skillIds: ['explicit'], content: ['EXPLICIT BODY'] });
  });

  it('keeps explicitly supplied skills out of system context without hiding other skills', () => {
    const blocks = buildDirectSkillInstructionBlocks(
      [
        { id: 'explicit', name: 'Explicit', description: 'Already supplied', files: [{ path: 'SKILL.md', content: 'EXPLICIT BODY' }] },
        { id: 'other', name: 'Other', description: 'Still attached', files: [{ path: 'SKILL.md', content: 'OTHER BODY' }] },
      ],
      { includeSkillMarkdown: true, suppliedSkillIds: ['explicit'] },
    );
    expect(blocks).toHaveLength(1);
    expect(blocks[0].content).toContain('OTHER BODY');
    expect(blocks[0].content).not.toContain('EXPLICIT BODY');
  });

  it('supplies a repeated skill once and does not require rereading injected instructions', () => {
    const skill = { id: 'shared', name: 'Shared', description: 'Workflow', files: [{ path: 'SKILL.md', content: 'UNIQUE PROCEDURE' }] };
    const blocks = buildDirectSkillInstructionBlocks([skill, skill], { includeSkillMarkdown: true });
    expect(blocks).toHaveLength(1);
    expect(blocks[0].content).toContain('UNIQUE PROCEDURE');
    expect(blocks[0].content).toContain('already supplied');
    expect(blocks[0].content).not.toContain('using read_skill');
    const metadata = buildDirectSkillInstructionBlocks([skill]);
    expect(metadata[0].content).toContain('using read_skill');
    expect(metadata[0].content).toContain('execute_tools({ name: "read_skill", args: { ref: "Shared" } })');
    expect(metadata[0].content).toContain('tools.read_skill({ ref: "Shared" }) inside execute_tools({ code_mode: true })');
    expect(metadata[0].content).not.toContain('UNIQUE PROCEDURE');
  });

  it('includes complete SKILL.md files in attachment order and excludes supporting files when injection is enabled', () => {
    const result = formatDirectSkillInstructions(
      [
        {
          name: 'First',
          description: 'First workflow',
          files: [
            { path: 'references/example.md', content: 'MUST NOT BE INJECTED' },
            { path: 'SKILL.md', content: '---\nname: first\n---\n\nFollow every step.\n' },
          ],
        },
        {
          name: 'Second',
          description: 'Second workflow',
          files: [{ path: 'nested/SKILL.md', content: '# Second instructions' }],
        },
      ],
      { includeSkillMarkdown: true },
    );

    expect(result).toContain('Available skills on this agent:');
    expect(result).toContain('The following skills are attached directly to this agent: First, Second.');
    expect(result).toContain('### SKILL.md\n---\nname: first\n---\n\nFollow every step.\n');
    expect(result).toContain('### SKILL.md\n# Second instructions');
    expect(result).not.toContain('MUST NOT BE INJECTED');
    expect(result.indexOf('## First')).toBeLessThan(result.indexOf('## Second'));
  });

  it('falls back to name and description when SKILL.md is missing or empty', () => {
    const result = formatDirectSkillInstructions(
      [
        { name: 'Legacy', description: 'Legacy workflow', files: [{ path: 'README.md', content: 'supporting content' }] },
        { name: 'Empty', description: 'Empty workflow', files: [{ path: 'SKILL.md', content: '   ' }] },
      ],
      { includeSkillMarkdown: true },
    );

    expect(result).toContain('## Legacy\n\nLegacy workflow');
    expect(result).toContain('## Empty\n\nEmpty workflow');
    expect(result).not.toContain('supporting content');
    expect(result).not.toContain('### SKILL.md');
  });

  it('prefers the root SKILL.md deterministically over legacy nested entrypoints when injection is enabled', () => {
    const result = formatDirectSkillInstructions(
      [
        {
          name: 'Deterministic',
          description: 'Stable entrypoint',
          files: [
            { path: 'legacy/SKILL.md', content: 'LEGACY CONTENT' },
            { path: 'SKILL.md', content: 'ROOT CONTENT' },
          ],
        },
      ],
      { includeSkillMarkdown: true },
    );

    expect(result).toContain('ROOT CONTENT');
    expect(result).not.toContain('LEGACY CONTENT');
  });

  it('rejects multiple legacy entrypoints when no root SKILL.md exists and injection is enabled', () => {
    expect(() =>
      formatDirectSkillInstructions(
        [
          {
            name: 'Ambiguous',
            description: 'Ambiguous legacy layout',
            files: [
              { path: 'one/SKILL.md', content: 'ONE' },
              { path: 'two/SKILL.md', content: 'TWO' },
            ],
          },
        ],
        { includeSkillMarkdown: true },
      ),
    ).toThrow('SKILL_ENTRYPOINT_AMBIGUOUS: Ambiguous');
  });

  it('omits the SKILL.md body by default (opt-in gate off), keeping name and description', () => {
    const result = formatDirectSkillInstructions([
      {
        name: 'Gated',
        description: 'Gated workflow',
        files: [{ path: 'SKILL.md', content: 'SECRET INSTRUCTIONS' }],
      },
    ]);

    expect(result).toContain('## Gated');
    expect(result).toContain('Gated workflow');
    expect(result).not.toContain('### SKILL.md');
    expect(result).not.toContain('SECRET INSTRUCTIONS');
  });

  it('never inspects skill files for ambiguity when the gate is off (no throw)', () => {
    // With the gate off the entrypoint is never selected, so an otherwise-ambiguous layout is inert.
    expect(() =>
      buildDirectSkillInstructionBlocks([
        {
          name: 'Ambiguous',
          description: 'Ambiguous legacy layout',
          files: [
            { path: 'one/SKILL.md', content: 'ONE' },
            { path: 'two/SKILL.md', content: 'TWO' },
          ],
        },
      ]),
    ).not.toThrow();
  });
});
