export interface DirectoryEntry {
  name: string;
  isDirectory: boolean;
  size: number;
  mtime: string;
}

export interface SearchResult {
  filePath: string;
  line: number;
  content: string;
}

export interface FileStat {
  size: number;
  created: string;
  modified: string;
  accessed: string;
  isDirectory: boolean;
  isFile: boolean;
}
