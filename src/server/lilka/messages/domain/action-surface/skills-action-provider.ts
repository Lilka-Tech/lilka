import { type ManifestScript, ManifestScriptSchema } from '@/server/lilka/skills/domain/types/skill.types';
import type { ActionCandidate } from '@/server/shared/types/action-surface';
import type { AttachedSkillMetadata } from '@/server/shared/types/message-generation.type';
import type { ActionProvider, ProviderContext } from './action-provider';
import { assertNativeDiscoveryAllowed, nativeDiscoveryPolicy, readPolicy } from './action-provider';
export class SkillsActionProvider implements ActionProvider {
  readonly id = 'skills' as const;
  private discovered = false;
  private skills: AttachedSkillMetadata[] = [];
  private selected?: string;
  private scripts = new Map<string, ManifestScript[]>();
  constructor(private readonly attached: AttachedSkillMetadata[] = []) {}
  isAvailable(context: ProviderContext): boolean {
    return this.attached.length > 0 || !!context.tools.search_skills || !!context.tools.read_skill;
  }
  async observe() {
    return {
      providerId: this.id,
      summary: this.selected ? `Skill: ${this.selected}` : this.discovered ? `${this.skills.length} skills discovered` : 'Skill discovery required',
    };
  }
  async discover(context: ProviderContext): Promise<ActionCandidate[]> {
    const action = (id: string, label: string, args: Record<string, unknown>, toolName?: string): ActionCandidate => ({
      id,
      providerId: this.id,
      label,
      description: label,
      fixedArgs: args,
      generatedFields: {},
      toolName,
      policy: id === 'skills:search' ? nativeDiscoveryPolicy(context, 'search_skills', 'execute_tool') : readPolicy,
    });
    if (!this.discovered) return [action('skills:search', 'search_skills', { query: context.objective })];
    const actions = [action('skills:search', 'search_skills', { query: context.objective })];
    if (!this.selected)
      return [
        ...actions,
        ...this.skills.slice(0, context.maxActions - 1).map((skill) =>
          action(`skills:select:${skill.id}`, `skill:${skill.name}`, {
            ref: skill.id,
          }),
        ),
      ];
    const skill = this.skills.find((item) => item.id === this.selected);
    if (!skill) return actions;
    const reader = context.tools.read_skill ? 'read_skill' : context.tools.execute_tool ? 'execute_tool' : undefined;
    if (reader)
      for (const file of [...new Set(['SKILL.md', 'manifest.json', ...(skill.files ?? []).map((item) => item.path)])].slice(0, context.maxActions - 2)) {
        const args = { ref: skill.id, path: file };
        actions.push(action(`skills:read:${skill.id}:${file}`, `read:${file}`, reader === 'read_skill' ? args : { name: 'read_skill', args }, reader));
      }
    const executor = context.tools.execute_skill_script ? 'execute_skill_script' : context.tools.execute_tool ? 'execute_tool' : undefined;
    if (executor)
      for (const script of this.scripts.get(skill.id) ?? []) {
        if (context.system === 'system1' && script.arguments.some((argument) => argument.required)) continue;
        const args = { ref: skill.id, scriptName: script.name, args: {} };
        actions.push({
          ...action(
            `skills:script:${skill.id}:${script.name}`,
            `run:${script.name}`,
            executor === 'execute_tool' ? { name: 'execute_skill_script', args } : args,
            executor,
          ),
          generatedFields: script.arguments.length
            ? executor === 'execute_tool'
              ? {
                  args: {
                    type: 'object',
                    properties: {
                      ref: { const: skill.id },
                      scriptName: { const: script.name },
                      args: {
                        type: 'object',
                        properties: Object.fromEntries(script.arguments.map((argument) => [argument.name, { type: 'string' }])),
                        required: script.arguments.filter((argument) => argument.required).map((argument) => argument.name),
                        additionalProperties: false,
                      },
                    },
                    required: ['ref', 'scriptName', 'args'],
                    additionalProperties: false,
                  },
                }
              : {
                  args: {
                    type: 'object',
                    properties: Object.fromEntries(script.arguments.map((argument) => [argument.name, { type: 'string' }])),
                    required: script.arguments.filter((argument) => argument.required).map((argument) => argument.name),
                    additionalProperties: false,
                  },
                }
            : {},
          policy: { ...readPolicy, risk: 'medium' },
        });
      }
    actions.push(action('skills:back', 'back to skills', {}));
    return actions;
  }
  acceptResult(action: ActionCandidate, args: Record<string, unknown>, result: unknown): void {
    if (!action.toolName) return;
    const input = action.toolName === 'execute_tool' ? (args.args as Record<string, unknown>) : args;
    if (typeof result === 'object' && result && 'scripts' in result && Array.isArray(result.scripts)) {
      this.scripts.set(
        String(input.ref),
        result.scripts.flatMap((script) => {
          const parsed = ManifestScriptSchema.safeParse(script);
          return parsed.success ? [parsed.data] : [];
        }),
      );
    }
  }
  async validate(action: ActionCandidate, args: Record<string, unknown>, context: ProviderContext): Promise<void> {
    if (action.toolName) await this.execute(action, args, context);
  }
  async execute(action: ActionCandidate, args: Record<string, unknown>, context: ProviderContext): Promise<unknown> {
    if (action.toolName) {
      const ref = action.toolName === 'execute_tool' ? (args.args as Record<string, unknown>)?.ref : args.ref;
      if (!this.skills.some((skill) => skill.id === ref) || (this.attached.length && !this.attached.some((skill) => skill.id === ref)))
        throw new Error('ACTION_SKILL_REMOVED');
      const inner = action.toolName === 'execute_tool' ? (args.args as Record<string, unknown>) : args;
      if (inner.scriptName && !(this.scripts.get(String(ref)) ?? []).some((script) => script.name === inner.scriptName))
        throw new Error('ACTION_SKILL_SCRIPT_REMOVED');
      return { validated: true };
    }
    if (action.id === 'skills:search') {
      assertNativeDiscoveryAllowed(context, 'search_skills', 'execute_tool');
      let result: unknown;
      const direct = context.tools.search_skills;
      if (direct?.execute) result = await direct.execute(args, { abortSignal: context.signal });
      else if (context.tools.execute_tool?.execute)
        result = await context.tools.execute_tool.execute({ name: 'search_skills', args }, { abortSignal: context.signal });
      const rows = Array.isArray(result) ? result : [];
      this.skills = rows.flatMap((row: unknown) => {
        if (typeof row !== 'object' || !row || !(('id' in row && typeof row.id === 'string') || ('ref' in row && typeof row.ref === 'string'))) return [];
        const item = row as {
          id?: string;
          ref?: string;
          name?: string;
          description?: string;
          files?: unknown[];
        };
        return [
          {
            id: item.id ?? item.ref!,
            name: item.name ?? item.id ?? item.ref!,
            description: item.description ?? '',
            files: item.files?.flatMap((file) =>
              typeof file === 'string'
                ? [{ path: file }]
                : typeof file === 'object' && file && 'path' in file && typeof file.path === 'string'
                  ? [{ path: file.path }]
                  : [],
            ),
          },
        ];
      });
      if (!this.skills.length) this.skills = this.attached.slice(0, context.maxActions);
      this.discovered = true;
      this.selected = undefined;
      return {
        discovery: true,
        skills: this.skills.map((skill) => ({
          id: skill.id,
          name: skill.name,
        })),
      };
    }
    if (action.id === 'skills:back') this.selected = undefined;
    else {
      if (!this.skills.some((skill) => skill.id === args.ref)) throw new Error('ACTION_SKILL_REMOVED');
      this.selected = String(args.ref);
    }
    return { discovery: true, selectedSkill: this.selected };
  }
}
