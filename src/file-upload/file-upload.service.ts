import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { promises as fs } from 'fs';
import * as path from 'path';

/**
 * File storage used by the converter. Files live on local disk, one folder
 * per job. When merging into nest-abpas3, replace the bodies of these methods
 * with MinIO calls (keep local working copies for the converter itself).
 */
@Injectable()
export class FileUploadService implements OnModuleInit {
  readonly root: string;

  constructor(configService: ConfigService) {
    this.root = path.resolve(
      configService.get<string>('STORAGE_DIR') || './storage',
    );
  }

  async onModuleInit() {
    await fs.mkdir(this.jobsRoot, { recursive: true });
    await fs.mkdir(this.incomingRoot, { recursive: true });
  }

  get jobsRoot(): string {
    return path.join(this.root, 'jobs');
  }

  /** Where multer writes uploads before they are validated. */
  get incomingRoot(): string {
    return path.join(this.root, 'incoming');
  }

  jobPath(jobId: string, ...parts: string[]): string {
    return path.join(this.jobsRoot, jobId, ...parts);
  }

  async createJobFolder(jobId: string): Promise<void> {
    await fs.mkdir(this.jobPath(jobId), { recursive: true });
  }

  async moveIntoJob(source: string, jobId: string, name: string) {
    const target = this.jobPath(jobId, name);
    await fs.rename(source, target);
    return target;
  }

  async removeJobFolder(jobId: string): Promise<void> {
    await fs.rm(this.jobPath(jobId), { recursive: true, force: true });
  }

  async remove(filePath: string): Promise<void> {
    await fs.rm(filePath, { force: true });
  }

  async exists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }
}
