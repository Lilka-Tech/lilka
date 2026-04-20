export abstract class FileHasherContract {
  abstract hash(buffer: Buffer): Promise<string>;
}
