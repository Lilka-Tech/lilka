export interface DotAgentsMonacoSdkPayload {
  readonly files: ReadonlyArray<{ readonly path: string; readonly content: string }>;
  readonly globalTools?: ReadonlyArray<{ readonly alias: string; readonly packSlug: string; readonly slug: string }>;
  readonly globalHooks?: ReadonlyArray<{ readonly alias: string; readonly event: string; readonly slug: string }>;
  readonly globalHookPacks?: ReadonlyArray<{ readonly alias: string; readonly slug: string }>;
}

const registeredDisposables: Array<{ dispose(): void }> = [];

/**
 * Registers `@dotagents/sdk` and `@agents/*` ambient module declarations inside
 * Monaco's TypeScript language service so editors get real IntelliSense for
 * `defineTool`, `defineHook`, `defineHookPack`, `ctx.model`, `ctx.supportModel`,
 * `ctx.decisions`, and portable `@agents/*` re-exports.
 */
export function registerMonacoDotAgentsTypings(payload: DotAgentsMonacoSdkPayload): void {
  if (typeof window === 'undefined' || typeof UIEvent === 'undefined') return;

  void import('monaco-editor')
    .then((monaco) => {
      while (registeredDisposables.length > 0) {
        registeredDisposables.pop()?.dispose();
      }

      for (const file of payload.files) {
        const virtualPath = `file:///node_modules/@dotagents/sdk/${file.path}`;
        registeredDisposables.push(monaco.typescript.typescriptDefaults.addExtraLib(file.content, virtualPath));
      }

      const aliasLines: string[] = [];
      for (const tool of payload.globalTools ?? []) {
        aliasLines.push(
          `declare module '${tool.alias}' { import type { AnyDefinedTool } from '@dotagents/sdk'; const tool: AnyDefinedTool; export default tool; }`,
        );
      }
      for (const hook of payload.globalHooks ?? []) {
        aliasLines.push(
          `declare module '${hook.alias}' { import type { AnyDefinedHook } from '@dotagents/sdk'; const hook: AnyDefinedHook; export default hook; }`,
        );
      }
      for (const pack of payload.globalHookPacks ?? []) {
        aliasLines.push(
          `declare module '${pack.alias}' { import type { DefinedHookPack } from '@dotagents/sdk'; const pack: DefinedHookPack; export default pack; }`,
        );
      }
      if (aliasLines.length > 0) {
        registeredDisposables.push(
          monaco.typescript.typescriptDefaults.addExtraLib(`${aliasLines.join('\n')}\n`, 'file:///node_modules/@dotagents/global-aliases.d.ts'),
        );
      }
    })
    .catch(() => undefined);
}
