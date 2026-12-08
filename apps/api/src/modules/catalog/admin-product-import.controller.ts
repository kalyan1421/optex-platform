import {
  Controller,
  Get,
  Header,
  HttpCode,
  ParseBoolPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentUser, RequirePermission } from '../../auth/decorators';
import type { AuthUser } from '../../auth/auth-user';
import { ProductImportService, type ProductImportResult } from './product-import.service';

/** 2 MB holds ~10k product rows; multer stops reading past it (413). */
const IMPORT_MAX_BYTES = 2 * 1024 * 1024;

/**
 * SPEC-12 B — product CSV bulk import, mounted at `/api/admin/products`.
 * Gated by `products.write` (the permission that creates and edits products).
 */
@ApiTags('catalog')
@ApiBearerAuth()
@Controller('admin/products')
export class AdminProductImportController {
  constructor(private readonly imports: ProductImportService) {}

  @RequirePermission('products.write')
  @Get('import/template')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="optex-product-import-template.csv"')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Product import template (header row; one stock column per branch)' })
  @ApiOkResponse({ description: 'text/csv' })
  template(): Promise<string> {
    return this.imports.template();
  }

  @RequirePermission('products.write')
  @Post('import')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Import products from CSV (dry run, or all-or-nothing commit upserting by sku)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiQuery({ name: 'dryRun', required: false, type: Boolean, description: 'Default true' })
  @ApiOkResponse({ description: 'Report: summary, per-row errors and warnings, and the result' })
  @ApiUnprocessableEntityResponse({ description: 'Commit refused: the file has errors' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: IMPORT_MAX_BYTES, files: 1 } }))
  import(
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Query('dryRun', new ParseBoolPipe({ optional: true })) dryRun: boolean | undefined,
    @CurrentUser() actor: AuthUser,
  ): Promise<ProductImportResult> {
    // Safe default: a request that forgets the flag only previews.
    return this.imports.import(file, dryRun ?? true, actor);
  }
}
