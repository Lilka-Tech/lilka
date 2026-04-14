export type ParsedUserPrompt =
  | { type: 'text'; text: string }
  | { type: 'file'; mediaType: string; url: string };
