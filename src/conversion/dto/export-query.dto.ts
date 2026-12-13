import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsOptional } from 'class-validator';
import { PaperSize } from '../../common/enums/cad.enum';

export class ExportQueryDto {
  @ApiPropertyOptional({ enum: PaperSize, default: PaperSize.A3 })
  @IsOptional()
  @IsEnum(PaperSize)
  paper?: PaperSize;

  @ApiPropertyOptional({ enum: ['true', 'false'], default: 'false' })
  @IsOptional()
  @IsIn(['true', 'false'])
  monochrome?: string;
}
