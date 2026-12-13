import { PaperSize } from '../../common/enums/cad.enum';
import { FidelityReport } from './fidelity.interface';
import { DrawingSummary } from './scene.interface';

export interface PreviewTask {
  type: 'preview';
  dxfPath: string;
  svgPath: string;
}

export interface PlotTask {
  type: 'plot';
  dxfPath: string;
  format: 'pdf' | 'dwf';
  outputPath: string;
  paper?: PaperSize;
  monochrome?: boolean;
}

export interface CompareTask {
  type: 'compare';
  sourcePath: string;
  resultPath: string;
}

export type RenderTask = PreviewTask | PlotTask | CompareTask;

export interface PreviewResult {
  summary: DrawingSummary;
  /** Entity types that are stored in the file but not drawn in previews. */
  notDrawn: Record<string, number>;
  truncated: boolean;
}

export interface TaskResults {
  preview: PreviewResult;
  plot: PreviewResult;
  compare: FidelityReport;
}
