import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { CadVersion } from '../../common/enums/cad.enum';

export class ConvertDto {
  @ApiPropertyOptional({
    enum: CadVersion,
    default: CadVersion.AUTO,
    description:
      'Output AutoCAD version. AUTO keeps the version of the source.',
  })
  @IsOptional()
  @IsEnum(CadVersion)
  targetVersion?: CadVersion;

  @ApiPropertyOptional({
    default: false,
    description: 'Let the engine repair invalid objects (may remove them).',
  })
  @IsOptional()
  // Read the raw value: implicit conversion would turn "false" into true.
  @Transform(({ obj }) => obj.audit === true || obj.audit === 'true')
  @IsBoolean()
  audit?: boolean;
}
