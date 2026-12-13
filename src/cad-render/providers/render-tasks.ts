import { writeFileSync } from 'fs';
import {
  PreviewResult,
  RenderTask,
  TaskResults,
} from '../interfaces/render-task.interface';
import { loadDxf } from './dxf-parser';
import { renderDwf } from './dwf-renderer';
import { compare, summarize } from './fidelity-checker';
import { FontLibrary } from './font-library';
import { renderPdf } from './pdf-renderer';
import { SceneBuilder } from './scene-builder';
import { renderSvg } from './svg-renderer';

/** CPU heavy work, executed inside a worker thread. */
export function runTask(task: RenderTask): TaskResults[RenderTask['type']] {
  if (task.type === 'compare') {
    return compare(loadDxf(task.sourcePath), loadDxf(task.resultPath));
  }

  const doc = loadDxf(task.dxfPath);
  const scene = new SceneBuilder(doc, new FontLibrary()).build();
  const result: PreviewResult = {
    summary: summarize(doc),
    notDrawn: scene.skipped,
    truncated: scene.truncated,
  };

  if (task.type === 'preview') {
    writeFileSync(task.svgPath, renderSvg(scene));
  } else {
    const render = task.format === 'pdf' ? renderPdf : renderDwf;
    writeFileSync(task.outputPath, render(scene, task));
  }
  return result;
}
