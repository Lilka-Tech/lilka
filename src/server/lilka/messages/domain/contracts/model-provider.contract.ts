import type { LanguageModel } from 'ai';

/**
 * Domain-level abstraction for obtaining a language model instance from a
 * model entity. Implementations live in the outbound layer.
 */
export abstract class ModelProviderContract {
  abstract getModelInstance(model: any): LanguageModel;
}
