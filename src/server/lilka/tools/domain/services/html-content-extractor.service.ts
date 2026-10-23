import { Injectable } from '@nestjs/common';

const BLOCK_TAGS = new Set(['p', 'div', 'section', 'article', 'main', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'br', 'tr']);

@Injectable()
export class HtmlContentExtractorService {
  extract(html: string, pageUrl: string, maxChars: number): { title: string; content: string; truncated: boolean } {
    const withoutNoise = html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');

    const title = this.extractTitle(withoutNoise) || pageUrl;
    const region = this.pickMainRegion(withoutNoise);
    const text = this.htmlToPlainText(region);
    const normalized = text.replace(/\n{3,}/g, '\n\n').trim();
    const truncated = normalized.length > maxChars;
    const content = truncated ? `${normalized.slice(0, maxChars)}\n\n… [TRUNCATED]` : normalized;
    return { title, content, truncated };
  }

  private extractTitle(html: string): string {
    const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    return match ? this.decodeEntities(stripTags(match[1])).trim() : '';
  }

  private pickMainRegion(html: string): string {
    for (const pattern of [/<article[\s\S]*?<\/article>/i, /<main[\s\S]*?<\/main>/i, /<div[^>]+role=["']main["'][\s\S]*?<\/div>/i, /<body[\s\S]*?<\/body>/i]) {
      const match = html.match(pattern);
      if (match?.[0]) return match[0];
    }
    return html;
  }

  private htmlToPlainText(html: string): string {
    let withBreaks = html.replace(/<\s*br\s*\/?>/gi, '\n');
    for (const tag of BLOCK_TAGS) {
      withBreaks = withBreaks.replace(new RegExp(`<\\s*${tag}[^>]*>`, 'gi'), '\n');
      withBreaks = withBreaks.replace(new RegExp(`<\\s*/\\s*${tag}\\s*>`, 'gi'), '\n');
    }
    const stripped = stripTags(withBreaks);
    return this.decodeEntities(stripped)
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n');
  }

  private decodeEntities(value: string): string {
    return value
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
  }
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, ' ');
}
