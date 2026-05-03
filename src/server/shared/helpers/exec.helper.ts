import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export class ExecHelper {
  static execFileAsync = promisify(execFile);
}
