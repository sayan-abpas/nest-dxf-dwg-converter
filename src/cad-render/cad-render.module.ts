import { Module } from '@nestjs/common';
import { CadRenderService } from './cad-render.service';

@Module({
  providers: [CadRenderService],
  exports: [CadRenderService],
})
export class CadRenderModule {}
