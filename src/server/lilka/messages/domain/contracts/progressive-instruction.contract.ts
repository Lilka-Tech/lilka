export abstract class ProgressiveInstructionContract {
  abstract queryToolInstructions(): Promise<string>;
  abstract querySkillInstructions(): Promise<string>;
  abstract queryMcpInstructions(): Promise<string>;
}
