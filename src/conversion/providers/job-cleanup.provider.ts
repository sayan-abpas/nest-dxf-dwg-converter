import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { promises as fs } from 'fs';
import * as path from 'path';
import { DEFAULT_JOB_TTL_HOURS } from '../../common/constants/common.constants';
import { FileUploadService } from '../../file-upload/file-upload.service';
import { JobRepository } from './job-repository.provider';

/** Deletes uploaded and converted drawings once they expire. */
@Injectable()
export class JobCleanupProvider {
  private readonly logger = new Logger(JobCleanupProvider.name);
  private readonly ttlMs: number;

  constructor(
    config: ConfigService,
    private readonly storage: FileUploadService,
    private readonly jobs: JobRepository,
  ) {
    this.ttlMs =
      Number(config.get('JOB_TTL_HOURS') || DEFAULT_JOB_TTL_HOURS) * 3_600_000;
  }

  @Cron(CronExpression.EVERY_HOUR)
  async removeExpired(): Promise<void> {
    const limit = Date.now() - this.ttlMs;
    for (const folder of [this.storage.jobsRoot, this.storage.incomingRoot]) {
      for (const name of await fs.readdir(folder)) {
        if (this.jobs.isLocked(name)) continue;
        const target = path.join(folder, name);
        const stats = await fs.stat(target).catch(() => null);
        if (stats && stats.mtimeMs < limit) {
          await fs.rm(target, { recursive: true, force: true });
          this.logger.log(`Removed expired ${name}`);
        }
      }
    }
  }
}
