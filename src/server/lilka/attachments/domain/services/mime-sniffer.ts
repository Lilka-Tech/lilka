/**
 * Lightweight magic-byte sniffer. Only recognizes a small, load-bearing set
 * of formats (PDF, PNG, JPEG, GIF, WebP, ZIP/Office, MP3, MP4) — when the
 * claimed mimeType IS in this set and the bytes say something else, the
 * upload is rejected. Unknown signatures pass through (text files, obscure
 * binary formats, etc.) so we don't become over-restrictive.
 *
 * Not a substitute for content scanning — just enough to block the obvious
 * "client says image/jpeg but sent a PDF" mistakes and spoofing attempts.
 */

interface Signature {
  mimeType: string;
  matches(buf: Buffer): boolean;
}

export interface SniffResult {
  /** True when the declared mime is plausible for the bytes. */
  ok: boolean;
  /** Reason for rejection when ok=false. Empty on ok=true. */
  reason: string;
  /** The signature that matched (if any); useful for logging. */
  detected: string | null;
}

export class MimeSniffer {
  private static readonly SIGNATURES: Signature[] = [
    { mimeType: 'application/pdf', matches: (b) => MimeSniffer.startsWith(b, [0x25, 0x50, 0x44, 0x46]) },
    { mimeType: 'image/png', matches: (b) => MimeSniffer.startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
    { mimeType: 'image/jpeg', matches: (b) => MimeSniffer.startsWith(b, [0xff, 0xd8, 0xff]) },
    { mimeType: 'image/gif', matches: (b) => MimeSniffer.startsWith(b, [0x47, 0x49, 0x46, 0x38]) },
    {
      mimeType: 'image/webp',
      matches: (b) => MimeSniffer.startsWith(b, [0x52, 0x49, 0x46, 0x46]) && MimeSniffer.startsWith(b, [0x57, 0x45, 0x42, 0x50], 8),
    },
    // ZIP family — also matches docx/xlsx/pptx/jar. When client declares those
    // office types, a ZIP signature is fine.
    { mimeType: 'application/zip', matches: (b) => MimeSniffer.startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || MimeSniffer.startsWith(b, [0x50, 0x4b, 0x05, 0x06]) },
    { mimeType: 'audio/mpeg', matches: (b) => MimeSniffer.startsWith(b, [0x49, 0x44, 0x33]) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) },
    { mimeType: 'video/mp4', matches: (b) => MimeSniffer.startsWith(b, [0x66, 0x74, 0x79, 0x70], 4) },
  ];

  private static readonly ZIP_COMPATIBLE_MIMES = new Set([
    'application/zip',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/java-archive',
    'application/epub+zip',
  ]);

  /**
   * Compare the declared `mimeType` against the buffer's magic bytes. Unknown
   * signatures return ok=true so arbitrary formats (txt, csv, proprietary)
   * still upload. Known signature conflicts return ok=false.
   */
  static sniff(buf: Buffer, declared: string): SniffResult {
    for (const sig of MimeSniffer.SIGNATURES) {
      if (!sig.matches(buf)) continue;
      // ZIP matches need the mime in the ZIP-compatible allow-list
      if (sig.mimeType === 'application/zip') {
        if (MimeSniffer.ZIP_COMPATIBLE_MIMES.has(declared)) {
          return { ok: true, reason: '', detected: sig.mimeType };
        }
        return {
          ok: false,
          reason: `Bytes indicam container ZIP (ex. .docx/.xlsx/.zip), mas mimeType declarado foi '${declared}'`,
          detected: sig.mimeType,
        };
      }
      if (declared === sig.mimeType) {
        return { ok: true, reason: '', detected: sig.mimeType };
      }
      return {
        ok: false,
        reason: `Bytes indicam '${sig.mimeType}', mas mimeType declarado foi '${declared}'`,
        detected: sig.mimeType,
      };
    }
    return { ok: true, reason: '', detected: null };
  }

  private static startsWith(buf: Buffer, bytes: number[], offset = 0): boolean {
    if (buf.length < offset + bytes.length) return false;
    for (let i = 0; i < bytes.length; i++) {
      if (buf[offset + i] !== bytes[i]) return false;
    }
    return true;
  }
}
