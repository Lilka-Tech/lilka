/** Parse the complete publication. Never infer a result from prose/fragments. */
export function parseOperationalEnvelope(text: string): unknown {
  const value = text.trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n```$/.exec(value);
  return JSON.parse(fenced ? fenced[1] : value);
}
