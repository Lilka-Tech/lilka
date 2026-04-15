import type { LanguageModel } from 'ai';

export abstract class ModelProviderContract {
  abstract getModelInstance(model: any): LanguageModel;
}
