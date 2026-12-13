import {
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'child_process';
import { existsSync, promises as fs, readdirSync } from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  DEFAULT_ODA_CONCURRENCY,
  DEFAULT_ODA_TIMEOUT_MS,
} from '../../common/constants/common.constants';
import { CadVersion } from '../../common/enums/cad.enum';
import { Semaphore } from '../../common/utils/concurrency.util';
import {
  CadConverter,
  ConvertRequest,
} from '../interfaces/cad-converter.interface';

/**
 * Wraps the ODA File Converter command line:
 *   ODAFileConverter <inDir> <outDir> <version> <DWG|DXF> <recurse> <audit> <filter>
 * It works on folders, so every call gets its own private in/out folders.
 */
@Injectable()
export class OdaConverterProvider implements CadConverter {
  private readonly logger = new Logger(OdaConverterProvider.name);
  private readonly executable: string | null;
  private readonly timeoutMs: number;
  private readonly useXvfb: boolean;
  private readonly queue: Semaphore;

  constructor(config: ConfigService) {
    this.executable = this.locate(config.get<string>('ODA_CONVERTER_PATH'));
    this.timeoutMs = Number(
      config.get('ODA_TIMEOUT_MS') || DEFAULT_ODA_TIMEOUT_MS,
    );
    this.useXvfb = config.get('ODA_USE_XVFB') === 'true';
    this.queue = new Semaphore(
      Number(config.get('ODA_MAX_CONCURRENCY') || DEFAULT_ODA_CONCURRENCY),
    );
    if (this.executable) this.logger.log(`ODA engine: ${this.executable}`);
    else
      this.logger.error(
        'ODA File Converter not found. Set ODA_CONVERTER_PATH.',
      );
  }

  isAvailable(): boolean {
    return this.executable !== null;
  }

  async convert(request: ConvertRequest): Promise<void> {
    if (!this.executable) {
      throw new ServiceUnavailableException(
        'Conversion engine is not installed. Set ODA_CONVERTER_PATH to the ODA File Converter executable.',
      );
    }
    if (request.version === CadVersion.AUTO) {
      throw new InternalServerErrorException('Version must be resolved first.');
    }
    await this.queue.run(() => this.execute(request));
  }

  private async execute(request: ConvertRequest): Promise<void> {
    const work = await fs.mkdtemp(path.join(os.tmpdir(), 'oda-'));
    const inDir = path.join(work, 'in');
    const outDir = path.join(work, 'out');
    try {
      await fs.mkdir(inDir);
      await fs.mkdir(outDir);
      const inputExt = path.extname(request.inputPath).toLowerCase();
      // Fixed ASCII name: user file names never reach the command line.
      await fs.copyFile(
        request.inputPath,
        path.join(inDir, `drawing${inputExt}`),
      );

      await this.runProcess([
        inDir,
        outDir,
        request.version,
        request.outputFormat.toUpperCase(),
        '0',
        request.audit ? '1' : '0',
        `*${inputExt}`,
      ]);

      const produced = path.join(outDir, `drawing.${request.outputFormat}`);
      if (!existsSync(produced) || (await fs.stat(produced)).size === 0) {
        const reason = await this.readErrorLog(outDir);
        this.logger.warn(`Conversion failed: ${reason}`);
        throw new UnprocessableEntityException(
          `The drawing could not be converted. It may be corrupt or incomplete.${reason ? ` Engine message: ${reason}` : ''}`,
        );
      }
      await fs.copyFile(produced, request.outputPath);
    } finally {
      await fs.rm(work, { recursive: true, force: true });
    }
  }

  private runProcess(args: string[]): Promise<void> {
    const command = this.useXvfb ? 'xvfb-run' : this.executable;
    const fullArgs = this.useXvfb ? ['-a', this.executable, ...args] : args;

    return new Promise((resolve, reject) => {
      execFile(
        command,
        fullArgs,
        { timeout: this.timeoutMs, windowsHide: true },
        (error) => {
          if (!error) return resolve();
          this.logger.error(`ODA process error: ${error.message}`);
          reject(
            new UnprocessableEntityException(
              error.killed
                ? 'Conversion timed out.'
                : 'The conversion engine failed on this drawing.',
            ),
          );
        },
      );
    });
  }

  private async readErrorLog(outDir: string): Promise<string> {
    const files = await fs.readdir(outDir);
    const log = files.find((f) => f.toLowerCase().endsWith('.err'));
    if (!log) return '';
    const text = await fs.readFile(path.join(outDir, log), 'utf8');
    return text.replace(/\s+/g, ' ').trim().slice(0, 300);
  }

  private locate(configured?: string): string | null {
    if (configured) return existsSync(configured) ? configured : null;

    if (process.platform === 'win32') {
      const root = path.join(
        process.env.ProgramFiles || 'C:\\Program Files',
        'ODA',
      );
      if (!existsSync(root)) return null;
      return (
        readdirSync(root)
          .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
          .map((dir) => path.join(root, dir, 'ODAFileConverter.exe'))
          .find((exe) => existsSync(exe)) ?? null
      );
    }

    const candidates = [
      '/usr/bin/ODAFileConverter',
      '/usr/local/bin/ODAFileConverter',
      '/Applications/ODAFileConverter.app/Contents/MacOS/ODAFileConverter',
    ];
    return candidates.find((exe) => existsSync(exe)) ?? null;
  }
}
