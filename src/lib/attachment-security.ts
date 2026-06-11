import type { FileUIPart } from 'ai';

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_ATTACHMENTS = 4;

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp']);

export interface AttachmentScanResult {
  safe: boolean;
  reason?: string;
}

interface AttachmentLike {
  filename?: string | null;
  mediaType?: string | null;
  url?: string | null;
}

function extensionFor(filename?: string | null): string {
  return filename?.split('.').pop()?.toLowerCase() ?? '';
}

function bytesToAscii(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => (byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : ' '))
    .join('')
    .toLowerCase();
}

function isAllowedMagic(mediaType: string, bytes: Uint8Array): boolean {
  if (mediaType === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mediaType === 'image/png') {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mediaType === 'image/gif') {
    const header = bytesToAscii(bytes.slice(0, 6));
    return header === 'gif87a' || header === 'gif89a';
  }
  if (mediaType === 'image/webp') {
    const riff = bytesToAscii(bytes.slice(0, 4));
    const webp = bytesToAscii(bytes.slice(8, 12));
    return riff === 'riff' && webp === 'webp';
  }
  return false;
}

function hasActiveContent(bytes: Uint8Array): boolean {
  const sample = bytesToAscii(bytes.slice(0, 120_000));
  return /<script|javascript:|vbscript:|onerror\s*=|onload\s*=|<iframe|<object|<embed|<svg|%pdf-|pk\x03\x04/.test(sample);
}

function decodeDataUrl(url?: string | null): { mediaType: string; bytes: Uint8Array } | null {
  if (!url?.startsWith('data:')) return null;

  const match = url.match(/^data:([^;,]+);base64,(.+)$/);
  if (!match) return null;

  try {
    const binary = globalThis.atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }

    return {
      mediaType: match[1].toLowerCase(),
      bytes,
    };
  } catch {
    return null;
  }
}

export async function scanBrowserFile(file: File): Promise<AttachmentScanResult> {
  const mediaType = file.type.toLowerCase();
  const extension = extensionFor(file.name);

  if (!ALLOWED_IMAGE_TYPES.has(mediaType)) {
    return { safe: false, reason: 'Only JPG, PNG, GIF, and WebP image attachments are allowed.' };
  }

  if (!ALLOWED_EXTENSIONS.has(extension)) {
    return { safe: false, reason: 'The attachment file extension is not allowed.' };
  }

  if (file.size <= 0 || file.size > MAX_ATTACHMENT_BYTES) {
    return { safe: false, reason: 'Each attachment must be between 1 byte and 5 MB.' };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isAllowedMagic(mediaType, bytes)) {
    return { safe: false, reason: 'The attachment content does not match its image type.' };
  }

  if (hasActiveContent(bytes)) {
    return { safe: false, reason: 'The attachment contains active or embedded content and was blocked.' };
  }

  return { safe: true };
}

export function scanFilePart(part: AttachmentLike): AttachmentScanResult {
  const mediaType = part.mediaType?.toLowerCase() ?? '';
  const extension = extensionFor(part.filename);
  const decoded = decodeDataUrl(part.url);

  if (!ALLOWED_IMAGE_TYPES.has(mediaType)) {
    return { safe: false, reason: 'Only JPG, PNG, GIF, and WebP image attachments are allowed.' };
  }

  if (extension && !ALLOWED_EXTENSIONS.has(extension)) {
    return { safe: false, reason: 'The attachment file extension is not allowed.' };
  }

  if (!decoded) {
    return { safe: false, reason: 'Attachment data must be an inline base64 image.' };
  }

  if (decoded.mediaType !== mediaType) {
    return { safe: false, reason: 'Attachment media type does not match its data payload.' };
  }

  if (decoded.bytes.length <= 0 || decoded.bytes.length > MAX_ATTACHMENT_BYTES) {
    return { safe: false, reason: 'Each attachment must be between 1 byte and 5 MB.' };
  }

  if (!isAllowedMagic(mediaType, decoded.bytes)) {
    return { safe: false, reason: 'The attachment content does not match its image type.' };
  }

  if (hasActiveContent(decoded.bytes)) {
    return { safe: false, reason: 'The attachment contains active or embedded content and was blocked.' };
  }

  return { safe: true };
}

export function scanFileParts(parts: FileUIPart[]): AttachmentScanResult {
  if (parts.length > MAX_ATTACHMENTS) {
    return { safe: false, reason: `Attach no more than ${MAX_ATTACHMENTS} images at a time.` };
  }

  for (const part of parts) {
    const result = scanFilePart(part);
    if (!result.safe) return result;
  }

  return { safe: true };
}
