export abstract class TerminalPathValidatorContract {
  abstract validatePath(userPath: string): Promise<string>;
}
