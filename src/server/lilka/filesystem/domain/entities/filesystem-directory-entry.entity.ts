/**
 * Lean shape returned by directory listing. The Code explorer tree only ever needs
 * name/path/isDirectory to render and lazily expand nodes, so listing intentionally
 * avoids the `stat()`-derived metadata (size, mtime, permissions, ...) that
 * `FilesystemEntryEntity` carries for single-file operations (read/write/stat).
 */
export class FilesystemDirectoryEntryEntity {
  name!: string;
  path!: string;
  isDirectory!: boolean;
}
