import {
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as path from 'path';
import { Worker } from 'worker_threads';
import { DEFAULT_WORKER_MEMORY_MB } from '../common/constants/common.constants';
import { Semaphore } from '../common/utils/concurrency.util';
import { RenderTask, TaskResults } from './interfaces/render-task.interface';

/** Runs parsing / rendering off the main thread so the API stays responsive. */
@Injectable()
export class CadRenderService {
  private readonly logger = new Logger(CadRenderService.name);
  private readonly memoryMb: number;
  private readonly queue = new Semaphore(2);

  constructor(config: ConfigService) {
    this.memoryMb = Number(
      config.get('RENDER_WORKER_MEMORY_MB') || DEFAULT_WORKER_MEMORY_MB,
    );
  }

  run<T extends RenderTask>(task: T): Promise<TaskResults[T['type']]> {
    return this.queue.run(() => this.spawn(task));
  }

  private spawn<T extends RenderTask>(
    task: T,
  ): Promise<TaskResults[T['type']]> {
    return new Promise((resolve, reject) => {
      const fail = (reason: string) => {
        this.logger.error(`${task.type} failed: ${reason}`);
        reject(
          new UnprocessableEntityException(
            /memory/i.test(reason)
              ? 'The drawing is too large to process with the current memory limit.'
              : 'The drawing could not be read. It may be corrupt.',
          ),
        );
      };

      const worker = new Worker(
        path.join(__dirname, 'workers', 'render.worker.js'),
        {
          workerData: task,
          resourceLimits: { maxOldGenerationSizeMb: this.memoryMb },
        },
      );
      worker.once('message', (message) => {
        if (message.error) fail(message.error);
        else resolve(message.result);
      });
      worker.once('error', (error) => fail(error.message));
      worker.once('exit', (code) => {
        // No effect if a message already settled the promise.
        if (code !== 0) fail(`worker exited with code ${code} (memory?)`);
      });
    });
  }
}
