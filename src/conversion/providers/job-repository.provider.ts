import { Injectable, NotFoundException } from '@nestjs/common';
import { promises as fs } from 'fs';
import { JobStatus } from '../../common/enums/cad.enum';
import { FileUploadService } from '../../file-upload/file-upload.service';
import { ConversionJob } from '../interfaces/conversion-job.interface';

/**
 * Job records, stored as job.json next to the job's files. In nest-abpas3 this
 * is the one class to re-implement on top of MSSQL.
 */
@Injectable()
export class JobRepository {
  private readonly active = new Set<string>();

  constructor(private readonly storage: FileUploadService) {}

  async save(job: ConversionJob): Promise<ConversionJob> {
    const file = this.storage.jobPath(job.id, 'job.json');
    await fs.writeFile(`${file}.tmp`, JSON.stringify(job));
    await fs.rename(`${file}.tmp`, file);
    return job;
  }

  async find(id: string): Promise<ConversionJob> {
    try {
      const text = await fs.readFile(
        this.storage.jobPath(id, 'job.json'),
        'utf8',
      );
      const job: ConversionJob = JSON.parse(text);
      // A restart can leave a job half way through a conversion.
      if (job.status === JobStatus.CONVERTING && !this.active.has(id)) {
        job.status = JobStatus.FAILED;
        job.error = 'The server restarted during conversion. Please retry.';
      }
      return job;
    } catch {
      throw new NotFoundException(
        'Conversion job not found. It may have expired.',
      );
    }
  }

  /** Returns false if the job is already being converted. */
  lock(id: string): boolean {
    if (this.active.has(id)) return false;
    this.active.add(id);
    return true;
  }

  unlock(id: string): void {
    this.active.delete(id);
  }

  isLocked(id: string): boolean {
    return this.active.has(id);
  }
}
