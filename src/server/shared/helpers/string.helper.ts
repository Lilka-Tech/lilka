export class StringHelper {
  static uniqueNonEmpty(values: (string | undefined | null)[]): string[] {
    return [...new Set(values.filter((v): v is string => !!v && v.trim().length > 0))];
  }
}
