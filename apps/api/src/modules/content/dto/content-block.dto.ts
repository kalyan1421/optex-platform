import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';

/** Keys of `content_blocks` (migration 0088). Mirrors the table's CHECK. */
export const CONTENT_BLOCK_KEYS = ['returns', 'warranty', 'delivery_notes', 'faq_extra'] as const;
export type ContentBlockKey = (typeof CONTENT_BLOCK_KEYS)[number];

export const MAX_CONTENT_MARKDOWN = 20000;

export function isContentBlockKey(v: string): v is ContentBlockKey {
  return (CONTENT_BLOCK_KEYS as readonly string[]).includes(v);
}

/** Body for `PUT /admin/content-blocks/:key`. Empty markdown = use the built-in copy. */
export class UpdateContentBlockDto {
  @ApiProperty({
    description:
      'Markdown text. Headings (#, ##, ###), paragraphs, **bold**, *italic*, lists and ' +
      "[links](https://…). Raw HTML is shown as text. Empty = the page's built-in copy.",
    maxLength: MAX_CONTENT_MARKDOWN,
  })
  @IsString()
  @MaxLength(MAX_CONTENT_MARKDOWN)
  markdown!: string;
}

/** A content block. `updatedAt`/`updatedBy` are null for a never-edited key. */
export class ContentBlockDto {
  @ApiProperty({ enum: CONTENT_BLOCK_KEYS })
  key!: ContentBlockKey;

  @ApiProperty()
  markdown!: string;

  @ApiProperty({ nullable: true, type: String })
  updatedAt!: string | null;

  @ApiProperty({ nullable: true, type: String, format: 'uuid' })
  updatedBy!: string | null;
}
