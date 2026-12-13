import { FidelityReport } from '../../cad-render/interfaces/fidelity.interface';
import { PreviewResult } from '../../cad-render/interfaces/render-task.interface';
import { CadFormat, CadVersion, JobStatus } from '../../common/enums/cad.enum';

export interface ConversionJob {
  id: string;
  /** Upload name without extension, used for downloads. */
  name: string;
  originalName: string;
  size: number;
  createdAt: string;
  status: JobStatus;
  error?: string;

  sourceFormat: CadFormat;
  targetFormat: CadFormat;
  sourceVersion: CadVersion;
  /** Binary DXF uploads need a text copy before they can be read. */
  binaryDxf: boolean;
  source: PreviewResult;

  outputVersion?: CadVersion;
  outputSize?: number;
  durationMs?: number;
  result?: PreviewResult;
  verification?: FidelityReport;
}
