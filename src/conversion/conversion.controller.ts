import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Response } from 'express';
import { createReadStream } from 'fs';
import { ExportFormat } from '../common/enums/cad.enum';
import { ConversionService } from './conversion.service';
import { ConvertDto } from './dto/convert.dto';
import { ExportQueryDto } from './dto/export-query.dto';

enum PreviewSide {
  SOURCE = 'source',
  RESULT = 'result',
}

@ApiTags('DXF / DWG Conversion')
@Controller('conversions')
export class ConversionController {
  constructor(private readonly conversionService: ConversionService) {}

  @Get('capabilities')
  @ApiOperation({ summary: 'Engine status and supported options' })
  capabilities() {
    return this.conversionService.capabilities();
  }

  @Post()
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOperation({ summary: 'Upload a DXF or DWG drawing' })
  create(@UploadedFile() file: Express.Multer.File) {
    return this.conversionService.create(file);
  }

  @Post(':id/convert')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Convert DXF to DWG, or DWG to DXF' })
  convert(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConvertDto) {
    return this.conversionService.convert(id, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Job status and verification report' })
  find(@Param('id', ParseUUIDPipe) id: string) {
    return this.conversionService.find(id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a job and its files' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.conversionService.remove(id);
  }

  @Get(':id/preview/:side')
  @SkipThrottle()
  @ApiOperation({ summary: 'SVG preview of the source or converted drawing' })
  async preview(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('side', new ParseEnumPipe(PreviewSide)) side: PreviewSide,
    @Res({ passthrough: true }) response: Response,
  ) {
    const file = await this.conversionService.preview(id, side);
    response.setHeader('Content-Security-Policy', "default-src 'none'");
    response.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(createReadStream(file), {
      type: 'image/svg+xml',
    });
  }

  // "/export" in the path also skips response wrapping in nest-abpas3.
  @Get(':id/export/:format')
  @ApiOperation({ summary: 'Download DWG, DXF, PDF or DWF' })
  async export(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('format', new ParseEnumPipe(ExportFormat)) format: ExportFormat,
    @Query() query: ExportQueryDto,
  ) {
    const file = await this.conversionService.export(id, format, query);
    const ascii = file.fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
    return new StreamableFile(createReadStream(file.path), {
      type: file.contentType,
      disposition: `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    });
  }
}
