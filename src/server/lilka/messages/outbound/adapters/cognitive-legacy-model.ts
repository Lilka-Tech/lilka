import type { LanguageModel } from 'ai';
import { withConfiguredInvocation } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { CognitiveOperationUnsupportedError } from '@/server/shared/modules/ai/cognitive-operation-error';
import type { CognitiveEngineRef } from '@/server/shared/types/cognitive-policy';

/** Legacy child sequencing stays authoritative; only its current model invocation is authorized. */
export async function resolveConfiguredLegacyModel(
  engine: CognitiveEngineRef,
  resolve: () => Promise<LanguageModel>,
  onInvoke?: () => Promise<void>,
  operation: 'loop' | 'generation' = 'loop',
): Promise<LanguageModel> {
  const model = await withConfiguredInvocation(engine, operation, resolve);
  if (typeof model === 'string') throw new CognitiveOperationUnsupportedError(operation, 'unresolved_model', engine);
  return new Proxy(model, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if ((property === 'doGenerate' || property === 'doStream') && typeof value === 'function') {
        return (...args: unknown[]) =>
          withConfiguredInvocation(engine, operation, async () => {
            await onInvoke?.();
            return Reflect.apply(value, target, args);
          });
      }
      return value;
    },
  });
}
