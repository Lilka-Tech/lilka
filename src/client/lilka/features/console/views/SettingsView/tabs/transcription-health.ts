/** A reachable server is required before dependency recommendations are meaningful. */
export async function queryTranscriptionHealth(
  url: string,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<{ ffmpeg: boolean; whisper: boolean }> {
  const response = await request(url, { signal });
  if (!response.ok) throw new Error('Audio health unavailable');
  const value = await response.json();
  if (typeof value?.ffmpeg !== 'boolean' || typeof value?.whisper !== 'boolean') throw new Error('Invalid audio health response');
  return { ffmpeg: value.ffmpeg, whisper: value.whisper };
}
