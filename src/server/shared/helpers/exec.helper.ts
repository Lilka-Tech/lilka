import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export class ExecHelper {
  static execFileAsync = execFileAsync;
}
