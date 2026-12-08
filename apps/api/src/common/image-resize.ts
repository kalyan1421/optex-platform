import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';

/**
 * SPEC-12 B: product image sizes. Every upload is converted to WebP at these
 * widths; the 1200 copy becomes the product's main image URL and the rest are
 * recorded in `products.image_variants` (migration 0099). Widest first.
 */
export const IMAGE_VARIANT_WIDTHS = [1200, 800, 400, 200] as const;
export type ImageVariantWidth = (typeof IMAGE_VARIANT_WIDTHS)[number];

/** WebP quality: visually lossless for product photos at a fraction of the size. */
const WEBP_QUALITY = 82;

/**
 * Hard ceiling on decoded pixels. The upload is already capped at 5 MB, but a
 * small, highly compressed file can still decode to a huge bitmap (a
 * "decompression bomb"); sharp refuses anything over this before allocating.
 */
const MAX_INPUT_PIXELS = 50_000_000;

export interface ImageVariant {
  width: ImageVariantWidth;
  buffer: Buffer;
}

/**
 * Resizes an already-validated upload (see `assertImageUpload`) to every
 * {@link IMAGE_VARIANT_WIDTHS} width as WebP.
 *
 * - `withoutEnlargement`: a 600 px source yields 600 px files for the 1200 and
 *   800 slots rather than blurry upscales; the slot keys stay the same so
 *   readers never need to know.
 * - `rotate()` applies the EXIF orientation first (phone photos), and the
 *   output carries no metadata (sharp strips it by default), so camera GPS
 *   tags never reach the public bucket.
 * - Animated GIFs are flattened to their first frame.
 */
export async function makeImageVariants(input: Buffer): Promise<ImageVariant[]> {
  try {
    const base = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, animated: false }).rotate();
    return await Promise.all(
      IMAGE_VARIANT_WIDTHS.map(async (width) => ({
        width,
        buffer: await base
          .clone()
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: WEBP_QUALITY })
          .toBuffer(),
      })),
    );
  } catch {
    throw new BadRequestException(
      'The image could not be read. Please re-export it and try again.',
    );
  }
}
