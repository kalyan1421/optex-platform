import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, RequirePermission } from '../../auth/decorators';
import type { AuthUser } from '../../auth/auth-user';
import { ContentService } from './content.service';
import { ContentBlockDto, UpdateContentBlockDto } from './dto/content-block.dto';

/**
 * `/api/content-blocks` — public read of the editable policy text
 * (Returns, Warranty, Delivery notes, extra FAQ entries; migration 0088).
 */
@ApiTags('content')
@Controller('content-blocks')
export class ContentController {
  constructor(private readonly content: ContentService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Every content block (empty markdown = use the built-in copy)' })
  @ApiOkResponse({ type: [ContentBlockDto] })
  list(): Promise<ContentBlockDto[]> {
    return this.content.list();
  }

  @Public()
  @Get(':key')
  @ApiOperation({ summary: 'One content block by key' })
  @ApiOkResponse({ type: ContentBlockDto })
  get(@Param('key') key: string): Promise<ContentBlockDto> {
    return this.content.get(key);
  }
}

/** `/api/admin/content-blocks` — edit with `content.write` (Super Admin, Marketing). */
@ApiTags('content')
@ApiBearerAuth()
@Controller('admin/content-blocks')
export class AdminContentController {
  constructor(private readonly content: ContentService) {}

  @RequirePermission('content.write')
  @Get()
  @ApiOperation({ summary: 'Every content block, with who/when last edited' })
  @ApiOkResponse({ type: [ContentBlockDto] })
  list(): Promise<ContentBlockDto[]> {
    return this.content.list();
  }

  @RequirePermission('content.write')
  @Put(':key')
  @ApiOperation({ summary: 'Replace a content block (audit-logged)' })
  @ApiOkResponse({ type: ContentBlockDto })
  update(
    @Param('key') key: string,
    @Body() dto: UpdateContentBlockDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ContentBlockDto> {
    return this.content.update(key, dto.markdown, user);
  }
}
