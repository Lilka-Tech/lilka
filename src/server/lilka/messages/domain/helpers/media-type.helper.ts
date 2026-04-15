export class MediaTypeHelper {
  static toModality(mediaType: string): string | null {
    if (mediaType.startsWith('image/')) return 'image';
    if (mediaType.startsWith('audio/')) return 'audio';
    if (mediaType.startsWith('video/')) return 'video';
    return null;
  }
}
