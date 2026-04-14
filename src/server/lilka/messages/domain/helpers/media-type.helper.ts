import { Injectable } from '@nestjs/common';

@Injectable()
export class MediaTypeHelper {
  toModality(mediaType: string): string | null {
    if (mediaType.startsWith('image/')) return 'image';
    if (mediaType.startsWith('audio/')) return 'audio';
    if (mediaType.startsWith('video/')) return 'video';
    return null;
  }
}
