export abstract class PromptContract {
  abstract getActivePromptContent(promptId: string): Promise<string | null>;
}
