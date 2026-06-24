export abstract class DapContract {
  abstract launch(strategy: 'node' | 'python', file: string): Promise<void>;
  abstract setBreakpoints(file: string, lines: number[]): Promise<any>;
  abstract continue(): Promise<any>;
  abstract step(): Promise<any>;
  abstract evaluate(expression: string): Promise<any>;
  abstract stackTrace(): Promise<any>;
  abstract scopes(frameId: number): Promise<any>;
  abstract disconnect(): Promise<void>;
}
