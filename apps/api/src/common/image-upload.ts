import { BadRequestException } from '@nestjs/common';

/**
 * Shared limits for the two admin image uploads (product images, promo
 * banners) — launch-readiness security item.
 *
 * Both used a bare `FileInterceptor('file')`, and multer's default is NO size
 * limit: a single request could buffer a multi-gigabyte body into memory on a
 * 512 MB Render instance. Product images also trusted the client-declared
 * MIME type, so an SVG (scriptable) or HTML file labelled `image/png` landed
 * in a PUBLIC bucket served from our Supabase origin.
 *
 * Now: multer stops reading at {@link IMAGE_UPLOAD_MAX_BYTES} (413 from Nest),
 * and {@link assertImageUpload} checks the declared type against an
 * allow-list AND against the file's leading bytes. The bucket-side limits in
 * migration 0049 match these.
 */
export const IMAGE_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

/** Pass to `FileInterceptor('file', IMAGE_UPLOAD_MULTER_OPTIONS)`. */
export const IMAGE_UPLOAD_MULTER_OPTIONS = {
  limits: { fileSize: IMAGE_UPLOAD_MAX_BYTES, files: 1 },
};

export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';

const EXTENSION: Record<AllowedImageMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

/** Identifies an image from its magic bytes; null for anything else. */
export function sniffImageMime(buffer: Buffer): AllowedImageMime | null {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  const head6 = buffer.subarray(0, 6).toString('latin1');
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'image/gif';
  if (
    buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buffer.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * Validates an uploaded image and returns its verified type and extension.
 * The returned (sniffed) type is what should be stored as the content type.
 */
export function assertImageUpload(
  file: { buffer?: Buffer; mimetype?: string; size?: number } | undefined,
): { mime: AllowedImageMime; extension: string } {
  if (!file?.buffer?.length) throw new BadRequestException('No image file provided');
  if (
    (file.size ?? file.buffer.length) > IMAGE_UPLOAD_MAX_BYTES ||
    file.buffer.length > IMAGE_UPLOAD_MAX_BYTES
  ) {
    throw new BadRequestException('Image must be 5 MB or smaller');
  }
  const declared = (file.mimetype ?? '').toLowerCase().replace('image/jpg', 'image/jpeg');
  if (!(declared in EXTENSION)) {
    throw new BadRequestException('Image must be JPG, PNG, WebP or GIF');
  }
  const sniffed = sniffImageMime(file.buffer);
  if (!sniffed) {
    throw new BadRequestException('That file is not a JPG, PNG, WebP or GIF image.');
  }
  if (sniffed !== declared) {
    throw new BadRequestException(
      `File contents do not match the declared type (${file.mimetype}). Please re-export the image.`,
    );
  }
  return { mime: sniffed, extension: EXTENSION[sniffed] };
}
