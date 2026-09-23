import { Injectable } from '@nestjs/common';
import type { HookEvent } from '@/server/shared/hooks';
import type { NativePluginComponentDescriptor } from '../plugin.types';

type JsonObject = Record<string, unknown>;

export type MappedNativeHook = {
  ref: string;
  event: string;
  name: string;
  description: string;
  hookEvent: HookEvent | null;
  matcher: string | null;
  commands: string[];
  resumePrompt: string;
  compatibility: 'supported' | 'unsupported';
};

const EVENT_TO_HOOK: Record<string, HookEvent> = {
  // biome-ignore lint/style/useNamingConvention: native Claude hook event names
  PostToolUse: { boundary: 'tool', phase: 'after' },
  // biome-ignore lint/style/useNamingConvention: native Claude hook event names
  PreToolUse: { boundary: 'tool', phase: 'before' },
  // biome-ignore lint/style/useNamingConvention: native Claude hook event names
  UserPromptSubmit: { boundary: 'turn', phase: 'before' },
  // biome-ignore lint/style/useNamingConvention: native Claude hook event names
  SessionEnd: { boundary: 'run', phase: 'after' },
  // biome-ignore lint/style/useNamingConvention: native Claude hook event names
  Stop: { boundary: 'run', phase: 'after' },
  // biome-ignore lint/style/useNamingConvention: native Claude hook event names
  SubagentStop: { boundary: 'run', phase: 'after' },
  // biome-ignore lint/style/useNamingConvention: native Claude hook event names
  TaskComplete: { boundary: 'run', phase: 'after' },
  // biome-ignore lint/style/useNamingConvention: native Claude hook event names
  Error: { boundary: 'run', phase: 'error' },
};

@Injectable()
export class NativePluginHookMapperService {
  mapManifest(hooks: JsonObject, namespace: string, sourcePath: string): NativePluginComponentDescriptor[] {
    const output: NativePluginComponentDescriptor[] = [];
    for (const [event, rawBindings] of Object.entries(hooks)) {
      const bindings = Array.isArray(rawBindings) ? rawBindings : [];
      bindings.forEach((binding, index) => {
        const mapped = this.mapBinding(event, binding, namespace, sourcePath, index);
        output.push({
          ref: mapped.ref,
          namespace: `${namespace}/hook/${this.slug(mapped.name)}`,
          kind: 'hook',
          name: mapped.name,
          description: mapped.description,
          sourcePath,
          compatibility: mapped.compatibility,
          config: {
            event: mapped.event,
            hookEvent: mapped.hookEvent,
            matcher: mapped.matcher,
            commands: mapped.commands,
            resumePrompt: mapped.resumePrompt,
            nativeEvent: event,
          },
          requiredSecrets: [],
        });
      });
      if (bindings.length === 0) {
        const mapped = this.mapBinding(event, {}, namespace, sourcePath, 0);
        output.push({
          ref: mapped.ref,
          namespace: `${namespace}/hook/${this.slug(mapped.name)}`,
          kind: 'hook',
          name: mapped.name,
          description: mapped.description,
          sourcePath,
          compatibility: mapped.compatibility,
          config: {
            event: mapped.event,
            hookEvent: mapped.hookEvent,
            matcher: mapped.matcher,
            commands: mapped.commands,
            resumePrompt: mapped.resumePrompt,
            nativeEvent: event,
          },
          requiredSecrets: [],
        });
      }
    }
    return output;
  }

  private mapBinding(event: string, binding: unknown, _namespace: string, _sourcePath: string, index: number): MappedNativeHook {
    const record = binding && typeof binding === 'object' ? (binding as JsonObject) : {};
    const matcher = typeof record.matcher === 'string' ? record.matcher : null;
    const hookEntries = Array.isArray(record.hooks) ? record.hooks : [];
    const commands = hookEntries
      .flatMap((entry) => {
        if (!entry || typeof entry !== 'object') return [];
        const hook = entry as JsonObject;
        if (typeof hook.command === 'string' && hook.command.trim()) return [hook.command.trim()];
        if (typeof hook.prompt === 'string' && hook.prompt.trim()) return [hook.prompt.trim()];
        return [];
      })
      .filter(Boolean);
    const hookEvent = EVENT_TO_HOOK[event] ?? null;
    const name = `${event}${matcher ? `:${matcher}` : ''}${index > 0 ? `:${index + 1}` : ''}`;
    const resumePrompt = this.buildResumePrompt(event, matcher, commands);
    return {
      ref: `hook:${this.slug(event)}${matcher ? `:${this.slug(matcher)}` : ''}${index > 0 ? `:${index + 1}` : ''}`,
      event,
      name,
      description: hookEvent
        ? `Mapped from native hook "${event}" to Lilka ${hookEvent.boundary}.${hookEvent.phase}`
        : `Native hook "${event}" has no stable Lilka Hook boundary yet`,
      hookEvent,
      matcher,
      commands,
      resumePrompt,
      compatibility: hookEvent ? 'supported' : 'unsupported',
    };
  }

  private buildResumePrompt(event: string, matcher: string | null, commands: string[]): string {
    return [
      `Execute plugin hook mapped from native event "${event}".`,
      matcher ? `Matcher: ${matcher}` : null,
      commands.length > 0 ? 'Hook actions to perform:' : 'Review the imported hook configuration and define the desired automation.',
      ...commands.map((command) => `- ${command}`),
    ]
      .filter((line): line is string => Boolean(line))
      .join('\n');
  }

  private slug(value: string): string {
    return (
      value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 80) || 'hook'
    );
  }
}
