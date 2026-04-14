import { Injectable } from '@nestjs/common';
import { REASONING_TAG_REGEX } from '../types/reasoning-tags.const';

@Injectable()
export class ReasoningTagsHelper {
  static stripReasoningTags(text: string): string {
    return text.replace(REASONING_TAG_REGEX, '');
  }
}
