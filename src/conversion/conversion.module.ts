import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { CadEngineModule } from '../cad-engine/cad-engine.module';
import { CadRenderModule } from '../cad-render/cad-render.module';
import { DEFAULT_MAX_FILE_SIZE_MB } from '../common/constants/common.constants';
import { FileUploadService } from '../file-upload/file-upload.service';
import { ConversionController } from './conversion.controller';
import { ConversionService } from './conversion.service';
import { JobCleanupProvider } from './providers/job-cleanup.provider';
import { JobRepository } from './providers/job-repository.provider';

@Module({
  imports: [
    CadEngineModule,
    CadRenderModule,
    MulterModule.registerAsync({
      inject: [ConfigService, FileUploadService],
      useFactory: (config: ConfigService, storage: FileUploadService) => ({
        storage: diskStorage({
          destination: (_req, _file, done) => done(null, storage.incomingRoot),
        }),
        limits: {
          files: 1,
          fileSize:
            Number(config.get('MAX_FILE_SIZE_MB') || DEFAULT_MAX_FILE_SIZE_MB) *
            1024 *
            1024,
        },
      }),
    }),
  ],
  controllers: [ConversionController],
  providers: [ConversionService, JobRepository, JobCleanupProvider],
  exports: [ConversionService],
})
export class ConversionModule {}
