import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { CadRenderService } from '../cad-render/cad-render.service';
import {
  CAD_CONVERTER,
  CadConverter,
} from '../cad-engine/interfaces/cad-converter.interface';
import { inspectCadFile } from '../cad-engine/utils/cad-file.util';
import {
  CadFormat,
  CadVersion,
  ExportFormat,
  JobStatus,
  PaperSize,
} from '../common/enums/cad.enum';
import { decodeUploadName, safeBaseName } from '../common/utils/file-name.util';
import { FileUploadService } from '../file-upload/file-upload.service';
import { ConvertDto } from './dto/convert.dto';
import { ExportQueryDto } from './dto/export-query.dto';
import { ConversionJob } from './interfaces/conversion-job.interface';
import { JobRepository } from './providers/job-repository.provider';

export interface DownloadableFile {
  path: string;
  fileName: string;
  contentType: string;
}

const CONTENT_TYPES: Record<ExportFormat, string> = {
  [ExportFormat.DXF]: 'image/vnd.dxf',
  [ExportFormat.DWG]: 'image/vnd.dwg',
  [ExportFormat.PDF]: 'application/pdf',
  [ExportFormat.DWF]: 'model/vnd.dwf',
};

@Injectable()
export class ConversionService {
  private readonly logger = new Logger(ConversionService.name);

  constructor(
    @Inject(CAD_CONVERTER) private readonly converter: CadConverter,
    private readonly renderer: CadRenderService,
    private readonly storage: FileUploadService,
    private readonly jobs: JobRepository,
  ) {}

  capabilities() {
    return {
      engineAvailable: this.converter.isAvailable(),
      versions: Object.values(CadVersion),
      paperSizes: Object.values(PaperSize),
    };
  }

  /** Validates the upload and prepares the preview of the source drawing. */
  async create(file: Express.Multer.File): Promise<ConversionJob> {
    if (!file) throw new BadRequestException('Choose a DXF or DWG file.');

    const id = randomUUID();
    try {
      const originalName = decodeUploadName(file.originalname);
      if (!/\.(dxf|dwg)$/i.test(originalName)) {
        throw new BadRequestException('Only .dxf and .dwg files are accepted.');
      }
      const info = await inspectCadFile(file.path);
      if (!info) {
        throw new BadRequestException(
          'This file is not a valid DXF or DWG drawing.',
        );
      }

      await this.storage.createJobFolder(id);
      await this.storage.moveIntoJob(file.path, id, `source.${info.format}`);

      const job: ConversionJob = {
        id,
        name: safeBaseName(originalName),
        originalName,
        size: file.size,
        createdAt: new Date().toISOString(),
        status: JobStatus.UPLOADED,
        sourceFormat: info.format,
        targetFormat:
          info.format === CadFormat.DXF ? CadFormat.DWG : CadFormat.DXF,
        sourceVersion: info.version,
        binaryDxf: info.binaryDxf,
        source: null,
      };

      // DWG and binary DXF are first read into a text DXF.
      if (info.format === CadFormat.DWG || info.binaryDxf) {
        await this.converter.convert({
          inputPath: this.storage.jobPath(id, `source.${info.format}`),
          outputPath: this.storage.jobPath(id, 'source-read.dxf'),
          outputFormat: CadFormat.DXF,
          version: info.version,
        });
      }

      job.source = await this.renderer.run({
        type: 'preview',
        dxfPath: this.sourceDxf(job),
        svgPath: this.storage.jobPath(id, 'source.svg'),
      });
      return await this.jobs.save(job);
    } catch (error) {
      await this.storage.removeJobFolder(id);
      throw error;
    } finally {
      await this.storage.remove(file.path);
    }
  }

  async convert(id: string, dto: ConvertDto): Promise<ConversionJob> {
    const job = await this.jobs.find(id);
    if (!this.jobs.lock(id)) {
      throw new ConflictException('This drawing is already being converted.');
    }

    const started = Date.now();
    try {
      job.status = JobStatus.CONVERTING;
      delete job.error;
      delete job.result;
      delete job.verification;
      await this.jobs.save(job);
      await this.removePlots(id);

      const version =
        !dto.targetVersion || dto.targetVersion === CadVersion.AUTO
          ? job.sourceVersion
          : dto.targetVersion;
      const output = this.resultFile(job);

      await this.converter.convert({
        inputPath: this.storage.jobPath(id, `source.${job.sourceFormat}`),
        outputPath: output,
        outputFormat: job.targetFormat,
        version,
        audit: dto.audit,
      });

      const readBack = await this.readBack(job, output, version);

      job.result = await this.renderer.run({
        type: 'preview',
        dxfPath: this.resultDxf(job),
        svgPath: this.storage.jobPath(id, 'result.svg'),
      });
      job.verification = await this.renderer.run({
        type: 'compare',
        sourcePath: this.sourceDxf(job),
        resultPath: readBack,
      });

      job.outputVersion = version;
      job.outputSize = (await fs.stat(output)).size;
      job.durationMs = Date.now() - started;
      job.status = JobStatus.COMPLETED;
      return await this.jobs.save(job);
    } catch (error) {
      job.status = JobStatus.FAILED;
      job.error =
        error instanceof HttpException ? error.message : 'Conversion failed.';
      await this.jobs.save(job);
      this.logger.error(`Job ${id} failed: ${error.message}`);
      throw error;
    } finally {
      this.jobs.unlock(id);
    }
  }

  find(id: string): Promise<ConversionJob> {
    return this.jobs.find(id);
  }

  async remove(id: string) {
    await this.jobs.find(id);
    if (this.jobs.isLocked(id)) {
      throw new ConflictException('Wait for the conversion to finish.');
    }
    await this.storage.removeJobFolder(id);
    return { id, deleted: true };
  }

  async preview(id: string, side: 'source' | 'result'): Promise<string> {
    const job = await this.jobs.find(id);
    if (side === 'result') this.assertCompleted(job);
    return this.storage.jobPath(id, `${side}.svg`);
  }

  /** Converted drawing (DWG/DXF) or a plot of it (PDF/DWF). */
  async export(
    id: string,
    format: ExportFormat,
    query: ExportQueryDto,
  ): Promise<DownloadableFile> {
    const job = await this.jobs.find(id);
    this.assertCompleted(job);

    const file: DownloadableFile = {
      path: '',
      fileName: `${job.name}.${format}`,
      contentType: CONTENT_TYPES[format],
    };

    if (format === ExportFormat.DXF || format === ExportFormat.DWG) {
      if (format !== (job.targetFormat as string)) {
        throw new BadRequestException(
          `This job produced a ${job.targetFormat.toUpperCase()} file.`,
        );
      }
      file.path = this.resultFile(job);
      return file;
    }

    const paper = query.paper ?? PaperSize.A3;
    const monochrome = query.monochrome === 'true';
    file.path = this.storage.jobPath(
      id,
      `plot-${paper}-${monochrome ? 'mono' : 'colour'}.${format}`,
    );

    if (!(await this.storage.exists(file.path))) {
      // Render to a private name so a parallel request never sees half a file.
      const partial = `${file.path}.${randomUUID()}.tmp`;
      await this.renderer.run({
        type: 'plot',
        dxfPath: this.resultDxf(job),
        format: format === ExportFormat.PDF ? 'pdf' : 'dwf',
        outputPath: partial,
        paper,
        monochrome,
      });
      await fs.rename(partial, file.path);
    }
    return file;
  }

  /**
   * Returns a DXF read from the produced file, for verification. A DXF result
   * is additionally taken through DWG to prove a CAD engine can load it.
   */
  private async readBack(
    job: ConversionJob,
    output: string,
    version: CadVersion,
  ): Promise<string> {
    if (job.targetFormat === CadFormat.DWG) {
      const dxf = this.resultDxf(job);
      await this.converter.convert({
        inputPath: output,
        outputPath: dxf,
        outputFormat: CadFormat.DXF,
        version,
      });
      return dxf;
    }

    const dwg = this.storage.jobPath(job.id, 'verify.dwg');
    const dxf = this.storage.jobPath(job.id, 'verify.dxf');
    await this.converter.convert({
      inputPath: output,
      outputPath: dwg,
      outputFormat: CadFormat.DWG,
      version,
    });
    await this.converter.convert({
      inputPath: dwg,
      outputPath: dxf,
      outputFormat: CadFormat.DXF,
      version,
    });
    return dxf;
  }

  private sourceDxf(job: ConversionJob): string {
    const direct = job.sourceFormat === CadFormat.DXF && !job.binaryDxf;
    return this.storage.jobPath(
      job.id,
      direct ? 'source.dxf' : 'source-read.dxf',
    );
  }

  private resultFile(job: ConversionJob): string {
    return this.storage.jobPath(job.id, `result.${job.targetFormat}`);
  }

  /** Text DXF of the converted drawing, used for previews and plots. */
  private resultDxf(job: ConversionJob): string {
    return job.targetFormat === CadFormat.DXF
      ? this.resultFile(job)
      : this.storage.jobPath(job.id, 'result-read.dxf');
  }

  private assertCompleted(job: ConversionJob) {
    if (job.status !== JobStatus.COMPLETED) {
      throw new ConflictException('Convert the drawing first.');
    }
  }

  private async removePlots(id: string) {
    const files = await fs.readdir(this.storage.jobPath(id));
    await Promise.all(
      files
        .filter((f) => f.startsWith('plot-'))
        .map((f) => this.storage.remove(this.storage.jobPath(id, f))),
    );
  }
}
