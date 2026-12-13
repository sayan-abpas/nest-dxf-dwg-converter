import { Module } from '@nestjs/common';
import { CAD_CONVERTER } from './interfaces/cad-converter.interface';
import { OdaConverterProvider } from './providers/oda-converter.provider';

@Module({
  providers: [{ provide: CAD_CONVERTER, useClass: OdaConverterProvider }],
  exports: [CAD_CONVERTER],
})
export class CadEngineModule {}
