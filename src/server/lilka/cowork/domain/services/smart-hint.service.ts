import { Injectable } from '@nestjs/common';
import type { EnrichedFile } from '../types/cowork.types';

@Injectable()
export class SmartHintService {
  build(files: EnrichedFile[]): string | undefined {
    const toOrganize = files.filter((file) => !file.isDirectory && file.classification && this.needsOrganizing(file)).length;
    const duplicates = files.filter((file) => file.classification?.suggested.toLowerCase().includes('duplicado')).length;

    if (toOrganize === 0 && duplicates === 0) return undefined;

    const parts: string[] = [];
    if (toOrganize > 0) parts.push(`${toOrganize} arquivos precisam de arrumação`);
    if (duplicates > 0) parts.push(`${duplicates} duplicados detectados`);
    return parts.join(' · ');
  }

  private needsOrganizing(file: EnrichedFile): boolean {
    const suggestion = file.classification?.suggested.toLowerCase() ?? '';
    if (!suggestion) return false;
    if (suggestion.includes('arquivar') || suggestion.includes('remover')) return true;
    return suggestion.includes('/');
  }
}
